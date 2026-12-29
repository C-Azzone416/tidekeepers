// Local declaration for the one-shot sender's synthetic compatibility test.
export function sendPreparedFeedback(options: {
  report: object;
  media: Blob | null;
  endpoint: string;
  getToken: () => Promise<string>;
}): Promise<{ id: string; status: 'ready' | 'processed'; gameId: string }>;
