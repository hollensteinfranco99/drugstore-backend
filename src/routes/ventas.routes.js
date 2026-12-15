import { Router } from "express";
import { anularVenta, insertarVenta, obtenerVentaPorId, obtenerVentas } from "../controllers/ventas.controllers.js";

const router = Router();

router.get("/ventas", obtenerVentas);
router.get("/ventas/:id", obtenerVentaPorId);
router.post("/ventas", insertarVenta);
router.patch("/ventas/:id/anular", anularVenta);

export default router;