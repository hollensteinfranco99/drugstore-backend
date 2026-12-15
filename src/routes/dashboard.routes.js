import { Router } from "express";
import {
  obtenerResumen,
  obtenerVentasSemana,
  obtenerVentasPorCategoria,
  obtenerFormaPago,
  obtenerTopProductos,
} from "../controllers/dashboard.controllers.js";

const router = Router();

router.get("/dashboard/resumen", obtenerResumen);
router.get("/dashboard/ventas-semana", obtenerVentasSemana);
router.get("/dashboard/ventas-categorias", obtenerVentasPorCategoria);
router.get("/dashboard/forma-pago", obtenerFormaPago);
router.get("/dashboard/top-productos", obtenerTopProductos);

export default router;
