// Local declaration for the subset used by the Tidekeepers mock harness.
export function prepareLocalFeedback(options: {
  blob: Blob | null;
  captureContext: {
    gameId: string;
    scene: string;
    sessionId: string;
    platform: string;
    input: 'unknown';
    capturedAt: string;
  };
  notes: string;
}): Promise<{
  report: { id: string; notes: string; scene: string; media: { type: string; bytes: number; sha256: string } | null };
  media: Blob | null;
}>;
