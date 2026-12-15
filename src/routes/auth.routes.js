import { Router } from "express";
import {
  login,
  solicitarCodigo,
  restablecerPassword,
} from "../controllers/auth.controllers.js";

const router = Router();

router.post("/login", login);
router.post("/recuperar/solicitar", solicitarCodigo);
router.post("/recuperar/restablecer", restablecerPassword);

export default router;