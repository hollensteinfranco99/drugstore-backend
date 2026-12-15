import { Router } from "express";
import { guardarAccesosRapidos, obtenerAccesosRapidos } from "../controllers/accesosRapidos.controllers.js";

const router = Router();

router.get("/favoritos", obtenerAccesosRapidos);
router.put("/favoritos", guardarAccesosRapidos);

export default router;