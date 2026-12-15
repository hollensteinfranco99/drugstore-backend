import { Router } from "express";
import { obtenerPerfil, cambiarPassword } from "../controllers/perfil.controllers.js";

const router = Router();

router.get("/perfil", obtenerPerfil);
router.post("/perfil/password", cambiarPassword);

export default router;