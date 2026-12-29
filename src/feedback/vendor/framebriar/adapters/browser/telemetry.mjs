// Enrolled-player telemetry (traces, logs, metrics) sent as OTLP/HTTP JSON through the
// Framebriar gateway. Contract: docs/telemetry.md. Zero dependencies, memory only: nothing
// is written to storage and nothing survives a reload. Not enrolled => every call is a no-op.
// Feedback correlation (docs/correlation.md): the shared page session ID, an in-memory ring of
// recent spans and logs, and on submit a `feedback.submitted` marker plus a consented excerpt.
export const TELEMETRY_SDK_VERSION='0.1.0';
export const TELEMETRY_LIMITS=Object.freeze({
  flushMs:60000,flushItems:200,flushBytes:64*1024,bufferBytes:1024*1024,bodyBytes:256*1024,
  keepaliveBytes:60*1024,itemBytes:32*1024,attributes:32,keyChars:128,valueChars:1024,arrayItems:32,
  bodyChars:4096,nameChars:128,events:32,eventAttributes:16,series:100,totalSeries:1000,
  instruments:200,histogramScale:8,histogramBuckets:160,maxBackoffMs:600000,minRetryAfterMs:1000,maxRetryAfterMs:3600000,
  ringMs:5*60000,ringLogs:200,ringSpans:200,consoleRepeatMs:10000,consolePerMinute:60,
});
const L=TELEMETRY_LIMITS;
const SEVERITY={trace:1,debug:5,info:9,warn:13,error:17,fatal:21};
const SEVERITY_TEXT={1:'TRACE',5:'DEBUG',9:'INFO',13:'WARN',17:'ERROR',21:'FATAL'};
const BLOCKED_STATES=new Set(['disconnected','unsupported-origin','disconnecting','connecting','telemetry-disabled']);
const KIND={internal:1,server:2,client:3,producer:4,consumer:5};
const SECRET_KEY=/pass(word|phrase)?|secret|token|auth|cookie|session[_-]?key|api[_-]?key|credential|invitation|e-?mail/i;
const EVIDENCE_KEY=/^(?:error\.|exception\.|feedback\.|framebriar\.(?:incident\.id$|report\.id$|match\.id$|correlation\.)|game\.match\.id$)/;
const METRIC_NAME=/^[A-Za-z][A-Za-z0-9_.\-/]{0,127}$/;
const encoder=new TextEncoder();
const utf8Length=globalThis.Buffer?.byteLength??(text=>/[^\x00-\x7f]/.test(text)?encoder.encode(text).length:text.length);
// OTLP timestamps are unsigned 64-bit nanoseconds. Ignore invalid overrides before conversion.
const validTime=ms=>Number.isFinite(ms)&&ms>=0&&ms<2**64/1e6;
const nanos=ms=>{const u=Math.round(ms*1000);return u===0?'0':Math.abs(u)<=9e15?`${u}000`:(BigInt(u)*1000n).toString();};
const HEX=Array.from({length:256},(_,i)=>i.toString(16).padStart(2,'0'));
const bytesToHex=b=>{let s='';for(let i=0;i<b.length;i++)s+=HEX[b[i]];return s;};
const SECRET_VALUE=/\b(?:Bearer\s+\S+|(?:token|password|passwd|secret|api[_-]?key|authorization|cookie|invitation)\s*[:=]\s*[^\s,;&]+)/gi;
const ACCESS_TOKEN=/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g;
const SCRUB_TRIGGER=/[@:=\\\/]|sk-|eyJ|\b(?:bearer\s|gh[pousr]_)/i;
const safeKeyCache=new Map();
const isSafeKey=key=>{
  let ok=safeKeyCache.get(key);
  if(ok===undefined){ok=Boolean(key)&&key.length<=L.keyChars&&!SECRET_KEY.test(key);if(safeKeyCache.size>=512)safeKeyCache.clear();safeKeyCache.set(key,ok);}
  return ok;
};

const MONTHS={Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};
const IMF_DATE=/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/;
const RFC850_DATE=/^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2})-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$/;
const ASCTIME_DATE=/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ( \d|\d{2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/;

function parseHttpDateUtc(trimmed,nowMs){
  let year,month,day,hour,minute,second,m,rfc850=false;
  if((m=IMF_DATE.exec(trimmed))){[,day,month,year,hour,minute,second]=m;month=MONTHS[month];}
  else if((m=RFC850_DATE.exec(trimmed))){[,day,month,year,hour,minute,second]=m;month=MONTHS[month];rfc850=true;}
  else if((m=ASCTIME_DATE.exec(trimmed))){[,month,day,hour,minute,second,year]=m;month=MONTHS[month];}
  else return null;
  day=+day;year=+year;hour=+hour;minute=+minute;second=+second;
  if(hour>23||minute>59||second>59||day<1||day>31)return null;
  if(rfc850){
    // RFC 9110 §5.6.7: a 2-digit year more than 50 years in the future maps to the past century.
    const nd=new Date(nowMs),nowYear=nd.getUTCFullYear();
    year=Math.floor(nowYear/100)*100+year;
    const tSec=hour*3600+minute*60+second,nowSec=nd.getUTCHours()*3600+nd.getUTCMinutes()*60+nd.getUTCSeconds();
    const afterNow=month>nd.getUTCMonth()||(month===nd.getUTCMonth()&&(day>nd.getUTCDate()||(day===nd.getUTCDate()&&tSec>nowSec)));
    if(nowYear-year>50)year+=100;
    else if(year-nowYear>50||(year-nowYear===50&&afterNow))year-=100;
  }
  const d=new Date(Date.UTC(year,month,day,hour,minute,second));
  return d.getUTCFullYear()===year&&d.getUTCMonth()===month&&d.getUTCDate()===day&&
    d.getUTCHours()===hour&&d.getUTCMinutes()===minute&&d.getUTCSeconds()===second?d.getTime():null;
}

// Parses RFC 9110 Retry-After (delta-seconds or strict UTC HTTP-date) into bounded ms, or null if absent/invalid.
export function parseRetryAfterMs(raw,nowMs=Date.now(),maxMs=L.maxRetryAfterMs){
  if(typeof raw!=='string')return null;
  const trimmed=raw.trim();
  if(!trimmed)return null;
  if(/^\d+(?:\.\d+)?$/.test(trimmed)){
    const seconds=Number(trimmed);
    if(!Number.isFinite(seconds)||seconds>=maxMs/1000)return maxMs;
    return Math.round(seconds*1000);
  }
  const at=parseHttpDateUtc(trimmed,nowMs);
  if(at===null)return null;
  return Math.min(maxMs,Math.max(0,at-nowMs));
}

// Slice by UTF-16 code units without splitting a surrogate pair; non-positive max returns ''.
function clipUtf16(text,max){
  if(max<=0)return '';
  if(text.length<=max)return text;
  const c=text.charCodeAt(max-1);
  return text.slice(0,c>=0xd800&&c<=0xdbff&&(text.charCodeAt(max)&0xfc00)===0xdc00?max-1:max);
}
// As in src/protocol.mjs: matches whole runs, so long text without an address takes linear time.
const scrubEmails=text=>text.includes('@')?text.replace(/\b[A-Z0-9._%+-]+(@[A-Z0-9.-]+\.[A-Z]{2,}\b)?/gi,(run,domain)=>domain?'[email]':run):text;
// Light client-side pass; the gateway redacts again but the SDK must not rely on it. The URL pattern also
// matches URLs with no query, which it leaves alone, so that long ones are scanned once.
export function scrubTelemetryText(value,max=L.valueChars){
  const text=String(value??'');
  if(text.length<43&&!SCRUB_TRIGGER.test(text))return clipUtf16(text,max);
  // Punctuation alone doesn't require the URL, email, prefixed credential or path passes.
  if(!/@|:\/\/|:\\|\/(?:Users|home|private|var\/folders)\/|sk-|eyJ|gh[pousr]_/i.test(text)){
    const clean=text.replace(SECRET_VALUE,'[redacted]');
    return clipUtf16(clean.length<43?clean:clean.replace(ACCESS_TOKEN,'[credential]'),max);
  }
  return clipUtf16(scrubEmails(text
    .replace(/\bfile:\/\/\S+/gi,'[path]')
    .replace(/\b(https?|wss?):\/\/[^\s?#"'<>]+(?:[?#][^\s"'<>)]*)?/gi,m=>m.replace(/[?#].*?(?=(?::\d+){1,2}$|$)/,'')))
    .replace(SECRET_VALUE,'[redacted]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]+|sk-[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_.-]{20,})/g,'[credential]')
    .replace(ACCESS_TOKEN,'[credential]')
    .replace(/(?:\b[A-Za-z]:\\|\/(?:Users|home|private|var\/folders)\/)[^\s:)]+/g,'[path]'),max);
}
function anyValue(v,depth=0){
  if(typeof v==='string')return {stringValue:scrubTelemetryText(v)};
  if(typeof v==='boolean')return {boolValue:v};
  if(typeof v==='bigint')return {intValue:v.toString()};
  if(typeof v==='number'){if(!Number.isFinite(v))return undefined;return Number.isSafeInteger(v)?{intValue:String(v)}:{doubleValue:v};}
  if(Array.isArray(v)&&depth===0){
    const values=v.slice(0,L.arrayItems).map(x=>anyValue(x,1)).filter(Boolean);
    return {arrayValue:{values}};
  }
  return undefined;
}
// Returns OTLP KeyValue[]: ≤32 attributes, keys ≤128 chars, strings ≤1 KiB, secrets dropped.
export function telemetryAttributes(attrs,max=L.attributes){
  const out=[];
  if(!attrs||typeof attrs!=='object')return out;
  for(const key in attrs){
    if(!Object.hasOwn(attrs,key))continue;
    if(out.length>=max)break;
    if(!isSafeKey(key))continue;
    const value=anyValue(attrs[key]);
    if(value)out.push({key,value});
  }
  return out;
}
const setAttribute=(list,key,raw)=>{
  if(!isSafeKey(key))return;
  const value=anyValue(raw);if(!value)return;
  const i=list.findIndex(x=>x.key===key);
  if(i>=0)list[i]={key,value};else if(list.length<L.attributes)list.push({key,value});
};
const scalarTag=v=>v.stringValue!==undefined?'s:'+v.stringValue:v.intValue!==undefined?'i:'+v.intValue:v.doubleValue!==undefined?'d:'+v.doubleValue:v.boolValue!==undefined?'b:'+v.boolValue:null;
const attrKey=list=>{
  if(list.length===1){const t=scalarTag(list[0].value);if(t!==null)return `${list[0].key}\0${t}`;}
  return JSON.stringify(list.map(x=>[x.key,x.value]).sort((a,b)=>a[0]<b[0]?-1:1));
};
const OVERFLOW_ATTRS=Object.freeze([Object.freeze({key:'otel.metric.overflow',value:Object.freeze({boolValue:true})})]);
const OVERFLOW_KEY=attrKey(OVERFLOW_ATTRS);
const name=(x,fallback)=>{const s=scrubTelemetryText(typeof x==='string'&&x?x:fallback,L.nameChars);return s||fallback;};

// Exponential histogram bucket index for |value| > 0 at `scale` (OTel definition: bucket i
// covers (base^i, base^(i+1)], base = 2^(2^-scale)). Exact powers of two use the exponent.
export function exponentialBucketIndex(value,scale){
  const v=Math.abs(value);
  const exp=Math.log2(v);
  if(Number.isInteger(exp))return scale>=0?exp*2**scale-1:((exp-1)>>-scale);
  return scale>=0?Math.ceil(exp*2**scale)-1:(Math.floor(exp)>>-scale);
}
export function createExponentialHistogram({maxScale=L.histogramScale,maxSize=L.histogramBuckets}={}){
  const fresh=()=>({b:new Map(),lo:Infinity,hi:-Infinity});
  let scale,count,sum,zero,min,max,pos,neg;
  const reset=()=>{scale=maxScale;count=0;sum=0;zero=0;min=Infinity;max=-Infinity;pos=fresh();neg=fresh();};
  reset();
  const shiftSide=(side,shift)=>{
    if(!side.b.size)return;
    const next=new Map();
    for(const [k,c] of side.b){const j=k>>shift;next.set(j,(next.get(j)??0)+c);}
    side.b=next;side.lo>>=shift;side.hi>>=shift;
  };
  return {
    record(value){
      if(!Number.isFinite(value))return;
      count++;sum+=value;if(value<min)min=value;if(value>max)max=value;
      if(value===0){zero++;return;}
      const side=value>0?pos:neg;
      let index=exponentialBucketIndex(value,scale);
      let lo=index<side.lo?index:side.lo,hi=index>side.hi?index:side.hi,shift=0;
      while(hi-lo+1>maxSize){shift++;lo>>=1;hi>>=1;}
      if(shift){shiftSide(pos,shift);shiftSide(neg,shift);scale-=shift;index=exponentialBucketIndex(value,scale);}
      side.b.set(index,(side.b.get(index)??0)+1);
      if(index<side.lo)side.lo=index;if(index>side.hi)side.hi=index;
    },
    get scale(){return scale;},get count(){return count;},
    snapshot(){
      const dense=s=>s.b.size?{offset:s.lo,bucketCounts:Array.from({length:s.hi-s.lo+1},(_,i)=>String(s.b.get(s.lo+i)??0))}:undefined;
      const out={count:String(count),sum,scale,zeroCount:String(zero)},p=dense(pos),n=dense(neg);
      if(p)out.positive=p;if(n)out.negative=n;
      if(count){out.min=min;out.max=max;}
      return out;
    },
    reset,
  };
}

// One session ID per page run, shared with feedback reports and replay manifests. It lives in a
// global symbol slot so local-export.mjs (protocol-only imports) and duplicate bundles agree on one
// value. Since 0.5.0 the default is a UUID v4 (replay requires one); older `s-<24 hex>` IDs and
// host-adopted IDs stay valid everywhere they were accepted before.
const SESSION=/^[A-Za-z0-9_-]{1,64}$/,SESSION_SLOT=Symbol.for('framebriar.page-session');
export function uuidV4(getRandomValues=a=>crypto.getRandomValues(a)){
  const b=new Uint8Array(16);getRandomValues(b);b[6]=b[6]&0x0f|0x40;b[8]=b[8]&0x3f|0x80;
  const h=bytesToHex(b);
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
export function pageSessionId(){
  if(SESSION.test(globalThis[SESSION_SLOT]??''))return globalThis[SESSION_SLOT];
  return globalThis[SESSION_SLOT]=uuidV4();
}
// Hosts that already have a run ID may adopt it; call before creating telemetry or reports.
export function setPageSessionId(id){
  if(typeof id!=='string'||!SESSION.test(id))throw Error('Invalid session id');
  return globalThis[SESSION_SLOT]=id;
}

const NOOP_SPAN=Object.freeze({traceId:'',spanId:'',recording:false,context:Object.freeze({traceId:'',spanId:''}),
  setAttribute(){return this;},setAttributes(){return this;},addEvent(){return this;},recordException(){return this;},setStatus(){return this;},end(){}});
const NOOP_INSTRUMENT=Object.freeze({add(){},record(){}});
// The export engine shared by the browser and Node adapters: spans, logs, metrics, batching, retries and
// the feedback excerpt. Internal: hosts use an adapter's createTelemetry(). It lives in this file because
// hosts vendor the adapters by file name.
// page: browser requests. Send no cookies, and keep the last token in memory for the keepalive flush on
// page hide. Disconnecting aborts the open request on either platform; dispose() aborts it only in a page.
export function createTelemetryEngine({access,endpoint,gameId,buildSha,sessionId,mode,now:clock,fetchImpl,setTimer,clearTimer,
  random,hex,onDiagnostic,sampleSpan=null,language,scopeName,version,page=false,maxQueueAgeMs=Infinity}){
  if(typeof endpoint!=='string'||!/^https?:\/\//.test(endpoint))throw Error('Telemetry endpoint required');
  if(buildSha!==null&&(typeof buildSha!=='string'||!/^[a-f0-9]{7,40}$/.test(buildSha)))throw Error('Invalid telemetry build');
  if(!['continuous','excerpt-only'].includes(mode))throw Error('Invalid telemetry mode');
  if(typeof sessionId!=='string'||!SESSION.test(sessionId))throw Error('Invalid telemetry session');
  const now=()=>{const ms=clock();return validTime(ms)?ms:Date.now();};
  const timeOf=ms=>validTime(ms)?ms:now();
  const continuous=mode==='continuous';
  const url=`${endpoint.replace(/\/$/,'')}/v1/telemetry`;
  const resource={attributes:telemetryAttributes({'service.name':gameId,...(buildSha?{'service.version':buildSha}:{}),
    'telemetry.sdk.name':'framebriar','telemetry.sdk.language':language,'telemetry.sdk.version':version})};
  const scope={name:scopeName,version};
  const headJson=JSON.stringify({v:1,gameId,...(buildSha?{buildSha}:{}),sessionId}).slice(0,-1);
  const resJson=JSON.stringify(resource),scopeJson=JSON.stringify(scope);
  const wrapSection=(key,kind,field,items)=>`,"${key}":{"resource${kind}":[{"resource":${resJson},"scope${kind}":[{"scope":${scopeJson},"${field}":[${items.join(',')}]}]}]}`;

  let queue=[],queuedBytes=0,lastToken,epoch=0,forbidden=false,disposed=false,timer,timerAt=Infinity,soon=false,inflight,requestAbort;
  let blockedUntil=0,failures=0,quotaFloor=L.minRetryAfterMs,splitting=false,batchLimit=L.bodyBytes-8*1024,seriesTotal=0,windowStart=now(),marker;
  // Diagnostics ring: already-sanitized spans/logs, last 5 min, never persisted. An item's state is 'local'
  // (not handed to the gateway), 'queued', 'inflight', 'sent' or 'rejected'.
  const ring={log:[],span:[]},instruments=new Map(),stack=[];
  const stats={sent:0,dropped:0,requests:0};
  const diag=(kind,detail)=>{try{onDiagnostic({kind,...detail});}catch{/* diagnostics never break the app */}};
  const statusOk=v=>v?.enrolled===true&&v.notice==null&&!BLOCKED_STATES.has(v.state);
  const enabled=()=>{if(disposed||forbidden)return false;try{return statusOk(access.status());}catch{return false;}};
  function clearAll(abort=true){
    if(abort)requestAbort?.abort();requestAbort=undefined;
    epoch++;queue=[];queuedBytes=0;stack.length=0;ring.log.length=0;ring.span.length=0;marker=undefined;
    for(const inst of instruments.values())inst.series.clear();
    seriesTotal=0;blockedUntil=0;failures=0;quotaFloor=L.minRetryAfterMs;lastToken=undefined;splitting=false;batchLimit=L.bodyBytes-8*1024;windowStart=now();
    clearTimer(timer);timer=undefined;timerAt=Infinity;
  }
  const unsubscribe=access.subscribe?.(view=>{
    // Re-entering an invitation (or disconnecting) lifts a 403 stop; disconnect forgets everything.
    if(view?.state==='connecting'||!view?.enrolled)forbidden=false;
    if(!statusOk(view))clearAll();
  });

  function arm(at){
    if(disposed||at>=timerAt)return;
    clearTimer(timer);timerAt=at;
    timer=setTimer(()=>{timer=undefined;timerAt=Infinity;void flush();},Math.max(0,at-now()));
  }
  const idle=()=>!queue.length&&!seriesTotal;
  const mark=(items,state)=>{for(const item of items)item.state=state;};
  const reject=batch=>{stats.dropped+=batch.length;mark(batch,'rejected');};
  const evict=()=>{
    if(queuedBytes<=L.bufferBytes)return;
    let n=0;
    while(n<queue.length&&queuedBytes>L.bufferBytes){const old=queue[n++];queuedBytes-=old.size;stats.dropped++;old.state='local';}
    if(n)queue.splice(0,n);
  };
  const fits=item=>{if(item.size<=L.itemBytes)return true;stats.dropped++;diag('oversize',{signal:item.signal});return false;};
  const itemOf=(signal,record,extra)=>{const json=JSON.stringify(record);return {signal,record,json,size:utf8Length(json),at:now(),state:'local',...extra};};
  function enqueue(item){
    if(!fits(item))return;
    if(item.signal!=='metric'&&idle())windowStart=now();
    item.queuedAt=now();item.state='queued';
    queue.push(item);queuedBytes+=item.size;
    evict();
    pressure();
  }
  const trimList=(list,max,cutoff)=>{
    let n=0;
    while(n<list.length&&(list.length-n>max||list[n].at<cutoff))n++;
    if(n)list.splice(0,n);
  };
  function trim(){
    const cutoff=now()-L.ringMs;
    trimList(ring.log,L.ringLogs,cutoff);
    trimList(ring.span,L.ringSpans,cutoff);
  }
  // Only continuous export is sampled. Local diagnostics stay available to a
  // later consented report. Never expose a mutable record to the hook.
  const sampling=continuous&&typeof sampleSpan==='function';
  function carriesEvidence(attrs){
    if(!attrs||typeof attrs!=='object')return false;
    for(const key in attrs)if(Object.hasOwn(attrs,key)&&EVIDENCE_KEY.test(key))return true;
    return false;
  }
  function exportSpan(record){
    const evidence=item=>item.name==='exception'||item.name==='feedback.submitted'||item.attributes.some(({key,value})=>
      (key==='http.response.status_code'||key==='http.status_code')&&Number(value.intValue??value.doubleValue??value.stringValue)>=400);
    if(evidence(record)||record.events?.some(evidence))return true;
    try{
      const {name,traceId,spanId,parentSpanId,kind}=record;
      const decision=sampleSpan(Object.freeze({name,traceId,spanId,parentSpanId,kind,statusCode:record.status.code}));
      // Synchronous opt-out only. A mistaken async hook must not leak a rejection.
      if(decision?.then)Promise.resolve(decision).catch(()=>{});
      return decision!==false;
    }catch{return true;}
  }
  function emit(signal,record,protectedSpan=false){
    const item=itemOf(signal,record);
    if(!fits(item))return;
    ring[signal].push(item);trim();
    if(!continuous)return;
    if(signal==='span'&&sampling&&!protectedSpan){
      const ticket=epoch,keep=exportSpan(record);
      if(!keep||ticket!==epoch||!enabled()||item.state!=='local')return;
    }
    enqueue(item);
  }
  function pressure(){
    arm(Math.max(blockedUntil,windowStart+L.flushMs));
    if(now()<blockedUntil||soon)return;
    if(queue.length+seriesTotal>=L.flushItems||queuedBytes>=L.flushBytes){
      soon=true;queueMicrotask(()=>{soon=false;void flush();});
    }
  }

  // ---- traces ----
  const parentOf=parent=>{
    if(parent===null)return undefined;
    const p=parent?.context??parent??stack.at(-1)?.context;
    return typeof p?.traceId==='string'&&typeof p.spanId==='string'&&/^[a-f0-9]{32}$/.test(p.traceId)&&/^[a-f0-9]{16}$/.test(p.spanId)&&!/^0+$/.test(p.traceId)&&!/^0+$/.test(p.spanId)?p:undefined;
  };
  function span(spanName,attrs,options={}){
    if(!enabled())return NOOP_SPAN;
    const parent=parentOf(options?.parent),born=epoch;
    const traceId=parent?.traceId??hex(16),spanId=hex(8),startTime=timeOf(options?.startTime);
    const startFloor=Math.trunc(Math.round(startTime*1000)/1000);
    const record={traceId,spanId,...(parent?{parentSpanId:parent.spanId}:{}),name:name(spanName,'span'),
      kind:KIND[options?.kind]??KIND.internal,startTimeUnixNano:nanos(startTime),endTimeUnixNano:'',
      attributes:telemetryAttributes(attrs),events:[],status:{code:0}};
    // Remember evidence even if an SDK attribute/event cap hides it from the hook.
    let ended=false,protectedSpan=sampling&&carriesEvidence(attrs);
    const handle={traceId,spanId,recording:true,context:Object.freeze({traceId,spanId}),
      setAttribute(key,value){
        if(!ended){
          if(sampling&&EVIDENCE_KEY.test(key))protectedSpan=true;
          setAttribute(record.attributes,key,value);
        }
        return handle;
      },
      setAttributes(values){for(const [k,v] of Object.entries(values??{}))handle.setAttribute(k,v);return handle;},
      addEvent(eventName,eventAttrs,time){
        if(!ended&&sampling&&(eventName==='exception'||eventName==='feedback.submitted'||carriesEvidence(eventAttrs)))protectedSpan=true;
        if(!ended&&record.events.length<L.events)record.events.push({timeUnixNano:nanos(timeOf(time)),name:name(eventName,'event'),attributes:telemetryAttributes(eventAttrs,L.eventAttributes)});
        return handle;
      },
      recordException(error,extra){
        if(!ended)handle.addEvent('exception',{...exceptionAttributes(error),...extra});
        return handle;
      },
      setStatus(code,message){
        if(ended)return handle;
        const c=code==='error'||code===2?2:code==='ok'||code===1?1:0;
        if(c===2)protectedSpan=true;
        record.status=c===2&&message?{code:c,message:scrubTelemetryText(message,L.valueChars)}:{code:c};
        return handle;
      },
      end(time){
        if(ended)return;ended=true;handle.recording=false;
        const i=stack.lastIndexOf(handle);if(i>=0)stack.splice(i,1);
        if(born!==epoch||!enabled())return;
        record.endTimeUnixNano=nanos(Math.max(timeOf(time),startFloor));
        if(!record.events.length)delete record.events;
        emit('span',record,protectedSpan);
      },
    };
    return handle;
  }
  function withSpan(spanName,attrsOrFn,maybeFn,options){
    const fn=typeof attrsOrFn==='function'?attrsOrFn:maybeFn;
    const attrs=typeof attrsOrFn==='function'?undefined:attrsOrFn;
    const s=span(spanName,attrs,options);
    if(s===NOOP_SPAN)return fn(s);
    // Active-span stack is synchronous; concurrent async work should pass {parent} explicitly.
    stack.push(s);
    const fail=e=>{s.recordException(e).setStatus('error',e?.message);s.end();throw e;};
    let result;
    try{result=fn(s);}catch(e){fail(e);}
    if(result&&typeof result.then==='function'){
      const i=stack.lastIndexOf(s);if(i>=0)stack.splice(i,1);
      return result.then(v=>{s.end();return v;},fail);
    }
    s.end();return result;
  }

  // ---- logs ----
  function exceptionAttributes(error){
    const e=error instanceof Error?error:{name:typeof error,message:String(error)};
    return {'exception.type':clipUtf16(String(e.name||'Error'),L.nameChars),'exception.message':e.message??'',
      ...(typeof e.stack==='string'?{'exception.stacktrace':e.stack}:{})};
  }
  function log(severity,body,attrs,options={}){
    if(!enabled())return;
    emit('log',logRecord(severity,body,attrs,options));
  }
  function logRecord(severity,body,attrs,options){
    const level=typeof severity==='string'?severity.toLowerCase():'info';
    const number=SEVERITY[level]??(Number.isInteger(severity)&&severity>=1&&severity<=24?severity:SEVERITY.info);
    const text=SEVERITY_TEXT[number]??String(number);
    const ctx=parentOf(options?.parent),t=nanos(timeOf(options?.time));
    return {timeUnixNano:t,observedTimeUnixNano:t,severityNumber:number,severityText:text,
      body:{stringValue:scrubTelemetryText(body,L.bodyChars)},attributes:telemetryAttributes(attrs),
      ...(ctx?{traceId:ctx.traceId,spanId:ctx.spanId}:{})};
  }
  function exception(error,attrs,options){
    if(!enabled())return;
    const details=exceptionAttributes(error);
    log('error',details['exception.message']||details['exception.type'],{...details,...attrs},options);
  }

  // ---- feedback correlation ----
  const tag=(list,reportId)=>{
    const keep=list.filter(x=>x.key!=='feedback.report.id'&&x.key!=='feedback.excerpt').slice(0,L.attributes-2);
    list.length=0;list.push(...keep,{key:'feedback.report.id',value:{stringValue:reportId}},{key:'feedback.excerpt',value:{boolValue:true}});
  };
  // Queues the marker and, with consent, tags the ring's unsent items for this report. An item waiting to go
  // out for an earlier report stays with that report. The adapter decides how to flush and what to return.
  function submit({reportId,traceId,spanId,includeDiagnostics}){
    let excerpt=0;
    if(includeDiagnostics){
      trim();
      for(const item of [...ring.span,...ring.log]){
        const queued=item.state==='queued';
        if(queued?item.excerpt:item.state!=='local')continue;
        tag(item.record.attributes,reportId);item.excerpt=true;
        const json=JSON.stringify(item.record),size=utf8Length(json);
        // Tagged in place, a queued item keeps its position; its age limit restarts with the report.
        if(queued){queuedBytes+=size-item.size;item.queuedAt=now();}
        item.json=json;item.size=size;
        if(!queued)enqueue(item);
        if(item.state==='queued')excerpt++;
      }
    }
    const parent=/^[a-f0-9]{32}$/.test(traceId??'')&&/^[a-f0-9]{16}$/.test(spanId??'')&&!/^0+$/.test(traceId)&&!/^0+$/.test(spanId)?{traceId,spanId}:null;
    marker=itemOf('log',logRecord('info','feedback.submitted',{'feedback.report.id':reportId},{parent}));
    enqueue(marker);
    return {marker,excerpt};
  }

  // ---- metrics (delta temporality) ----
  function instrument(kind,metricName,options){
    const {unit='',description=''}=options??{};
    // Metrics are continuous by nature and not part of the diagnostics excerpt.
    if(!continuous||typeof metricName!=='string'||!METRIC_NAME.test(metricName))return NOOP_INSTRUMENT;
    let inst=instruments.get(metricName);
    if(!inst&&instruments.size>=L.instruments){diag('instrument-limit',{name:metricName});return NOOP_INSTRUMENT;}
    if(!inst){inst={kind,name:metricName,unit:clipUtf16(String(unit),63),description:scrubTelemetryText(description,L.valueChars),series:new Map()};instruments.set(metricName,inst);}
    if(inst.kind!==kind){diag('instrument-conflict',{name:metricName});return NOOP_INSTRUMENT;}
    const seriesFor=attrs=>{
      let list,key;
      if(attrs==null){
        key='[]';const entry=inst.series.get(key);if(entry)return entry;
        list=[];
      }else{
        list=telemetryAttributes(attrs);key=list.length?attrKey(list):'[]';
        const entry=inst.series.get(key);if(entry)return entry;
      }
      if(inst.series.size>=L.series-1||seriesTotal>=L.totalSeries){
        const entry=inst.series.get(OVERFLOW_KEY);
        if(entry)return entry;
        if(seriesTotal>=L.totalSeries){stats.dropped++;return null;}
        list=[...OVERFLOW_ATTRS];key=OVERFLOW_KEY;
      }
      if(idle())windowStart=now();
      const entry={attributes:list,value:0,histogram:kind==='histogram'?createExponentialHistogram():undefined};
      inst.series.set(key,entry);seriesTotal++;pressure();
      return entry;
    };
    const live=()=>instruments.get(metricName)===inst&&enabled();
    if(kind==='counter')return Object.freeze({add(n,attrs){if(!live()||!Number.isFinite(n)||n<0)return;const s=seriesFor(attrs);if(s)s.value+=n;}});
    if(kind==='gauge')return Object.freeze({record(v,attrs){if(!live()||!Number.isFinite(v))return;const s=seriesFor(attrs);if(s)s.value=v;}});
    return Object.freeze({record(v,attrs){if(!live()||!Number.isFinite(v))return;seriesFor(attrs)?.histogram.record(v);}});
  }
  function collectMetrics(){
    const start=nanos(windowStart),end=now(),time=nanos(end);
    windowStart=end;
    for(const inst of instruments.values()){
      for(const s of inst.series.values()){
        const point={attributes:s.attributes,startTimeUnixNano:start,timeUnixNano:time};
        if(inst.kind==='histogram'){if(!s.histogram.count)continue;Object.assign(point,s.histogram.snapshot());}
        else point.asDouble=s.value;
        enqueue(itemOf('metric',point,{metric:inst}));
      }
      inst.series.clear();
    }
    seriesTotal=0;
  }

  // ---- export ----
  function encode(items){
    const spans=[],logs=[],metrics=new Map();
    for(const item of items){
      if(item.signal==='span')spans.push(item.json);
      else if(item.signal==='log')logs.push(item.json);
      else{
        const m=item.metric;let out=metrics.get(m.name);
        if(!out){
          out={prefix:JSON.stringify({name:m.name,...(m.unit?{unit:m.unit}:{}),...(m.description?{description:m.description}:{})}).slice(0,-1)+
            `,"${m.kind==='counter'?'sum':m.kind==='gauge'?'gauge':'exponentialHistogram'}":{`+
            `${m.kind==='counter'?'"aggregationTemporality":1,"isMonotonic":true,':m.kind==='histogram'?'"aggregationTemporality":1,':''}"dataPoints":[`,
            points:[]};
          metrics.set(m.name,out);
        }
        out.points.push(item.json);
      }
    }
    let out=headJson;
    if(spans.length)out+=wrapSection('traces','Spans','spans',spans);
    if(logs.length)out+=wrapSection('logs','Logs','logRecords',logs);
    if(metrics.size)out+=wrapSection('metrics','Metrics','metrics',[...metrics.values()].map(m=>`${m.prefix}${m.points.join(',')}]}}`));
    return out+'}';
  }
  function take(limit,maxBody){
    let n=0,size=0;
    while(n<queue.length&&(n===0||size+queue[n].size<=limit)){const item=queue[n++];queuedBytes-=item.size;size+=item.size;}
    const batch=queue.splice(0,n);
    let json=encode(batch);
    while(batch.length>1&&utf8Length(json)>maxBody){
      const back=batch.splice(Math.ceil(batch.length/2));
      for(const item of back)queuedBytes+=item.size;
      queue.unshift(...back);json=encode(batch);
    }
    mark(batch,'inflight');
    return {batch,json};
  }
  function requeue(batch){
    queue=batch.concat(queue);mark(batch,'queued');
    for(const item of batch)queuedBytes+=item.size;
    evict();
  }
  const backoff=ms=>{blockedUntil=now()+ms;arm(blockedUntil);};
  function jitter(ms,cap){
    let draw=0;
    try{const n=random();if(Number.isFinite(n))draw=Math.min(1,Math.max(0,n));}catch{/* use the floor */}
    return Math.min(cap,Math.round(ms*(1+0.2*draw)));
  }
  function retryDelay(floor=0){
    const exp=Math.min(L.maxBackoffMs,5000*2**failures);
    failures=Math.min(failures+1,7);
    return jitter(Math.max(exp,floor),floor>L.maxBackoffMs?L.maxRetryAfterMs:L.maxBackoffMs);
  }
  async function post(json,token,keepalive){
    stats.requests++;
    const init={method:'POST',redirect:'error',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:json,signal:AbortSignal.timeout(30000)};
    const controller=new AbortController();requestAbort=controller;
    init.signal=AbortSignal.any([controller.signal,init.signal]);
    try{return await fetchImpl(url,page?{...init,credentials:'omit',cache:'no-store',keepalive}:init);}
    finally{if(requestAbort===controller)requestAbort=undefined;}
  }
  function flush({keepalive=false}={}){
    if(inflight)return inflight;
    if(!enabled()){if(!disposed&&!forbidden)clearAll();return Promise.resolve(false);}
    // The regular timer can fire during a longer backoff; rearm it so queued items still go out afterwards.
    if(now()<blockedUntil){if(!idle())arm(blockedUntil);return Promise.resolve(false);}
    const ticket=epoch;
    // Offline retries are memory-only and expire, even when the page stays open for days.
    const cutoff=now()-Math.max(1000,Number(maxQueueAgeMs)||300000);
    queue=queue.filter(item=>{if(item.queuedAt>=cutoff)return true;queuedBytes-=item.size;reject([item]);return false;});
    collectMetrics();
    clearTimer(timer);timer=undefined;timerAt=Infinity;
    if(!queue.length)return Promise.resolve(true);
    const work=(async()=>{
      const {batch,json}=keepalive?take(Math.min(L.keepaliveBytes-6*1024,batchLimit),L.keepaliveBytes):take(batchLimit,L.bodyBytes);
      // The queue is FIFO, so once the newest marker is out, so are its excerpt and any earlier marker.
      const settle=()=>{if(!idle())arm(Math.max(blockedUntil,marker?.state==='queued'?now():windowStart+L.flushMs));};
      // Page hide: the game may stop access first, and awaiting storage risks unload. Reuse the
      // in-memory access token so the keepalive request starts synchronously.
      let token=keepalive?lastToken:undefined;
      if(!token){try{token=await access.getToken();}catch{token=undefined;}}
      if(typeof token!=='string')token=undefined;
      if(page&&token&&ticket===epoch)lastToken=token;
      if(ticket!==epoch)return false;
      if(!token){requeue(batch);backoff(retryDelay());return false;}
      let response;
      try{
        response=await post(json,token,keepalive);
        if(response.status===401&&ticket===epoch){
          await response.body?.cancel?.();
          let fresh;try{fresh=await access.getToken();}catch{fresh=undefined;}
          if(ticket!==epoch)return false;
          if(typeof fresh==='string'&&fresh){if(page)lastToken=fresh;response=await post(json,fresh,keepalive);}
        }
      }catch{response=undefined;}
      if(ticket!==epoch)return false;
      const status=response?.status??0;
      await response?.body?.cancel?.().catch?.(()=>{});
      if(ticket!==epoch)return false; // the session can change while the body is cancelled
      if(status!==429)quotaFloor=L.minRetryAfterMs;
      if(status>=200&&status<300){
        stats.sent+=batch.length;failures=0;mark(batch,'sent');
        // After a 413 split keep the smaller batches until the backlog drains, then restore.
        if(splitting&&queue.length){arm(now());return true;}
        splitting=false;batchLimit=L.bodyBytes-8*1024;
        if(queue.length>=L.flushItems||queuedBytes>=L.flushBytes)arm(now());else settle();
        return true;
      }
      if(status===401){reject(batch);diag('unauthorized',{});backoff(retryDelay());return false;}
      if(status===403){forbidden=true;reject(batch);clearAll();diag('forbidden',{});return false;}
      if(status===413){
        if(batch.length>1){splitting=true;batchLimit=Math.max(1,Math.floor(batch.reduce((n,x)=>n+x.size,0)/2));requeue(batch);arm(now());}
        else{reject(batch);settle();}
        return false;
      }
      if(status===429){
        const retryAfter=parseRetryAfterMs(response.headers?.get?.('retry-after'),now());
        requeue(batch);
        // Repeated zero/short hints must not keep a busy client at one retry/s.
        const delay=Math.max(quotaFloor,retryAfter??L.flushMs);
        quotaFloor=Math.min(2*quotaFloor,L.maxBackoffMs);
        backoff(jitter(delay,delay>L.maxBackoffMs?L.maxRetryAfterMs:L.maxBackoffMs));
        return false;
      }
      if(status===0||status===408||status>=500){
        requeue(batch);
        const retryAfter=parseRetryAfterMs(response?.headers?.get?.('retry-after'),now());
        backoff(retryDelay(retryAfter??0));
        return false;
      }
      reject(batch);settle();return false; // 400 and other 4xx: never retry
    })();
    const done=work.catch(()=>false).finally(()=>{if(inflight===done)inflight=undefined;});
    inflight=done;return done;
  }

  return {enabled,exceptionAttributes,submit,flush,diag,
    marker:()=>marker,epoch:()=>epoch,blocked:()=>now()<blockedUntil,inflight:()=>inflight,
    stats:()=>({...stats,buffered:queue.length,bufferedBytes:queuedBytes,ring:{logs:ring.log.length,spans:ring.span.length},series:seriesTotal,forbidden,blockedUntil}),
    dispose(){unsubscribe?.();clearAll(page);disposed=true;},
    // The part of the public API that is the same on every platform.
    api:{sessionId,mode,span,withSpan,log,exception,
      activeContext(){return stack.at(-1)?.context;},
      counter:(n,o)=>instrument('counter',n,o),
      gauge:(n,o)=>instrument('gauge',n,o),
      histogram:(n,o)=>instrument('histogram',n,o)},
  };
}

const REPORT_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Console arguments become text without dumping objects (they may hold private app state).
const consoleText=a=>typeof a==='string'?a:a instanceof Error?`${a.name||'Error'}: ${a.message}`:
  a===null||['number','boolean','bigint','undefined'].includes(typeof a)?String(a):`[${Array.isArray(a)?'array':typeof a}]`;

export function createTelemetry(options={}){
  let {access,endpoint=access?.endpoint,gameId,buildSha=null,sessionId,
  now=()=>Date.now(),fetchImpl=(...a)=>fetch(...a),setTimer=setTimeout,clearTimer=clearTimeout,
  random=()=>Math.random(),getRandomValues=a=>crypto.getRandomValues(a),
  document=globalThis.document,window=globalThis.window,requestFrame,cancelFrame,
  captureErrors=false,captureConsole=false,console:consoleImpl=globalThis.console,frameTime=false,
  maxQueueAgeMs=Infinity,sampleSpan=null,
  telemetry:mode='continuous',onDiagnostic=()=>{}}=options??{};
  const customFrame=requestFrame!==undefined;
  requestFrame=customFrame?requestFrame:globalThis.requestAnimationFrame?.bind(globalThis);
  cancelFrame=cancelFrame??(customFrame?undefined:globalThis.cancelAnimationFrame?.bind(globalThis));
  if(!access||typeof access.status!=='function'||typeof access.getToken!=='function')throw Error('Playtest access controller required');
  if(typeof gameId!=='string'||!/^[a-z0-9-]{1,60}$/.test(gameId))throw Error('Invalid telemetry game');
  const hex=n=>{const b=new Uint8Array(n);do getRandomValues(b);while(b.every(x=>x===0));return bytesToHex(b);};
  const engine=createTelemetryEngine({access,endpoint,gameId,buildSha,sessionId:sessionId??pageSessionId(),mode,now,fetchImpl,setTimer,clearTimer,
    random,hex,onDiagnostic,sampleSpan,language:'webjs',scopeName:'framebriar.browser',version:TELEMETRY_SDK_VERSION,page:true,maxQueueAgeMs});
  const {enabled,flush,diag,exceptionAttributes,api}=engine,{log,exception}=api;
  let disposed=false;

  // Call after the report commits locally. Marks the moment, sends the excerpt only when the
  // user left diagnostics included, and flushes now instead of on the 60 s timer.
  function feedbackSubmitted(input){
    const {reportId,traceId,spanId,includeDiagnostics=true}=input??{};
    if(!enabled()||typeof reportId!=='string'||!REPORT_ID.test(reportId))return Promise.resolve(false);
    const {excerpt}=engine.submit({reportId:reportId.toLowerCase(),traceId,spanId,includeDiagnostics:includeDiagnostics!==false});
    const result={marker:true,excerpt};
    return flush().then(()=>result,()=>result);
  }

  // ---- lifecycle and optional auto-instrumentation ----
  const hidden=()=>{if(document?.visibilityState==='hidden')void flush({keepalive:true});};
  const pagehide=()=>{void flush({keepalive:true});};
  document?.addEventListener?.('visibilitychange',hidden);
  window?.addEventListener?.('pagehide',pagehide);
  const onError=event=>exception(event?.error??event?.message??'Uncaught error',{'exception.escaped':true,'framebriar.source':'window.error'});
  const onRejection=event=>exception(event?.reason??'Unhandled rejection',{'exception.escaped':true,'framebriar.source':'unhandledrejection'});
  if(captureErrors){window?.addEventListener?.('error',onError);window?.addEventListener?.('unhandledrejection',onRejection);}
  // Opt-in console.error/console.warn capture: redacted like every log, one record per identical
  // message per 10 s (the next one reports how many were suppressed), at most 60 per minute.
  const consoleRestore=[];
  if(captureConsole&&consoleImpl){
    const seen=new Map();let minuteStart=now(),inMinute=0,inside=false;
    const capture=(level,args)=>{
      if(!enabled())return;
      const t=now(),body=args.map(consoleText).join(' ');
      const key=`${level}\0${scrubTelemetryText(body,256)}`,prior=seen.get(key);
      if(prior&&t-prior.at<L.consoleRepeatMs){prior.suppressed++;return;}
      if(t-minuteStart>=60000){minuteStart=t;inMinute=0;}
      if(inMinute>=L.consolePerMinute){diag('console-rate-limit',{});return;}
      inMinute++;
      seen.delete(key);seen.set(key,{at:t,suppressed:0});
      if(seen.size>256)seen.delete(seen.keys().next().value);
      const error=args.find(a=>a instanceof Error);
      log(level,body,{...(error?exceptionAttributes(error):{}),'console.method':level==='error'?'error':'warn',
        ...(prior?.suppressed?{'log.suppressed_count':prior.suppressed}:{})});
    };
    for(const [method,level] of [['error','error'],['warn','warn']]){
      const original=consoleImpl[method];
      if(typeof original!=='function')continue;
      const wrapped=function(...args){
        if(!inside){inside=true;try{capture(level,args);}catch{/* capture never breaks the app */}finally{inside=false;}}
        return original.apply(this,args);
      };
      consoleImpl[method]=wrapped;
      consoleRestore.push(()=>{if(consoleImpl[method]===wrapped)consoleImpl[method]=original;});
    }
  }
  let frameHandle=0,frameStop=false;
  if(frameTime&&requestFrame){
    const frames=api.histogram('framebriar.frame_time',{unit:'ms',description:'Mean frame time, sampled at most once per second'});
    let last,sampleStart,sum=0,n=0;
    const tick=t=>{
      frameHandle=0;
      if(frameStop)return;
      if(last!==undefined&&t>last){sum+=t-last;n++;}
      last=t;sampleStart??=t;
      if(t-sampleStart>=1000&&n){frames.record(sum/n);sum=0;n=0;sampleStart=t;}
      frameHandle=requestFrame(tick);
    };
    frameHandle=requestFrame(tick);
  }

  return Object.freeze({...api,feedbackSubmitted,stats:engine.stats,
    get enabled(){return enabled();},
    flush:options=>flush(options??{}),
    dispose(){
      if(disposed)return;
      disposed=frameStop=true;
      if(frameHandle){cancelFrame?.(frameHandle);frameHandle=0;}
      document?.removeEventListener?.('visibilitychange',hidden);
      window?.removeEventListener?.('pagehide',pagehide);
      window?.removeEventListener?.('error',onError);window?.removeEventListener?.('unhandledrejection',onRejection);
      for(const restore of consoleRestore)restore();
      engine.dispose();
    },
  });
}
