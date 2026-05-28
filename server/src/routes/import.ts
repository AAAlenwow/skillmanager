// POST /api/import — multipart zip 上传 + 解压到 targetDir。
import { Router } from 'express';
import type { Store } from '../workflowStore.js';
import { uploadZip, importZip, MAX_ZIP_BYTES } from '../importService.js';
import multer from 'multer';

export function importRouter(store: Store): Router {
  const router = Router();

  router.post('/', (req, res) => {
    uploadZip.single('file')(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        // multer 大小超限等
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: `文件超过大小上限 (${MAX_ZIP_BYTES / 1024 / 1024}MB)` });
          return;
        }
        res.status(400).json({
          error: uploadErr instanceof Error ? uploadErr.message : String(uploadErr),
        });
        return;
      }

      const file = (req as unknown as { file?: Express.Multer.File }).file;
      const targetDirId = (req.body?.targetDirId ?? '') as string;
      if (!file) {
        res.status(400).json({ error: '缺少 file 字段' });
        return;
      }
      if (!targetDirId) {
        res.status(400).json({ error: '缺少 targetDirId' });
        return;
      }

      try {
        const dirs = await store.listDirectories();
        const target = dirs.find((d) => d.id === targetDirId);
        if (!target) {
          res.status(400).json({ error: '目标目录不存在' });
          return;
        }
        const result = await importZip(file.buffer, file.originalname, target.path);
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  });

  return router;
}
