import { Router } from "express";
import { obtenerVentasPorHora, obtenerRentabilidad } from "../controllers/reportes.controllers.js";

const router = Router();

router.get("/reportes-mapa-calor", obtenerVentasPorHora);
router.get("/reportes-rentabilidad", obtenerRentabilidad);

export default router;