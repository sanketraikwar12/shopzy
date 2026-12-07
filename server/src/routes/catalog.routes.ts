import { Router } from 'express';
import { z } from 'zod';
import { searchCatalog } from '../catalog';
import { validate } from '../middleware/validate';
import { ok } from '../utils/response';

const router = Router();
router.get('/', validate({ query: z.object({ q: z.string().trim().max(100).default(''), category: z.string().max(60).optional() }) }), (req, res) => {
  return ok(res, searchCatalog(req.query.q as string, req.query.category as string | undefined));
});
export default router;
