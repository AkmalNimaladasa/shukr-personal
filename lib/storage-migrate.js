// One-time admin-only copy from the managed Roar S3 bucket to Backblaze B2.
// The source remains process.env.S3_*; destination uses B2_* until cutover.
module.exports = function storageMigrate(ctx) {
  const { app, auth, wrap } = ctx;
  const state = { running: false, startedAt: null, finishedAt: null, copied: 0, bytes: 0, sourceCount: 0, sourceBytes: 0, error: null, source: null, destination: null };

  function admin(req, res, next) {
    return ctx.isAdmin?.(req.user) ? next() : res.status(403).json({ error: 'Developer access only' });
  }

  async function listAll(client, bucket) {
    const { ListObjectsV2Command } = require('@aws-sdk/client-s3');
    const out = [];
    let ContinuationToken;
    do {
      const r = await client.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken }));
      out.push(...(r.Contents || []).filter(o => o.Key));
      ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (ContinuationToken);
    return out;
  }

  async function run() {
    if (state.running) return;
    const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
    const { NodeHttpHandler } = require('@smithy/node-http-handler');
    if (!ctx.s3 || !process.env.B2_BUCKET || !process.env.B2_ACCESS_KEY_ID || !process.env.B2_SECRET_ACCESS_KEY || !process.env.B2_ENDPOINT) {
      throw new Error('Migration requires the managed S3 source and all B2_* destination variables');
    }
    state.running = true; state.startedAt = new Date().toISOString(); state.finishedAt = null;
    state.copied = 0; state.bytes = 0; state.error = null;
    state.source = { bucket: process.env.S3_BUCKET };
    state.destination = { bucket: process.env.B2_BUCKET, endpoint: process.env.B2_ENDPOINT };
    try {
      const http = new NodeHttpHandler({ requestTimeout: 0, connectionTimeout: 30000 });
      const src = ctx.s3;
      const dst = new S3Client({ region: process.env.B2_REGION || 'us-east-005', endpoint: process.env.B2_ENDPOINT, forcePathStyle: true, requestHandler: http,
        credentials: { accessKeyId: process.env.B2_ACCESS_KEY_ID, secretAccessKey: process.env.B2_SECRET_ACCESS_KEY } });
      const objects = await listAll(src, process.env.S3_BUCKET);
      const existing = new Map((await listAll(dst, process.env.B2_BUCKET)).map(o => [o.Key, Number(o.Size || 0)]));
      state.sourceCount = objects.length; state.sourceBytes = objects.reduce((n, o) => n + Number(o.Size || 0), 0);
      for (const obj of objects) {
        const size = Number(obj.Size || 0);
        if (existing.get(obj.Key) === size) { state.copied += 1; state.bytes += size; continue; }
        let last;
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const r = await src.send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: obj.Key }));
            const body = Buffer.from(await r.Body.transformToByteArray());
            await dst.send(new PutObjectCommand({ Bucket: process.env.B2_BUCKET, Key: obj.Key, Body: body, ContentLength: body.length, ContentType: r.ContentType || 'application/octet-stream', CacheControl: r.CacheControl, ContentLanguage: r.ContentLanguage, ContentDisposition: r.ContentDisposition }));
            last = null; break;
          } catch (e) { last = e; if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 1000)); }
        }
        if (last) throw last;
        state.copied += 1; state.bytes += size;
      }
      const copied = await listAll(dst, process.env.B2_BUCKET);
      const total = copied.reduce((n, o) => n + Number(o.Size || 0), 0);
      if (copied.length !== state.sourceCount || total !== state.sourceBytes) throw new Error(`Verification mismatch: source ${state.sourceCount}/${state.sourceBytes}, destination ${copied.length}/${total}`);
      state.finishedAt = new Date().toISOString();
    } catch (e) {
      state.error = e.message || String(e); state.finishedAt = new Date().toISOString();
    } finally { state.running = false; }
  }

  app.get('/api/admin/storage-migration', auth, admin, wrap(async (req, res) => res.json({ ...state })));
  app.post('/api/admin/storage-migration', auth, admin, wrap(async (req, res) => {
    if (state.running) return res.status(409).json({ error: 'Migration already running', ...state });
    run();
    res.status(202).json({ ok: true, message: 'Migration started', ...state });
  }));
};
