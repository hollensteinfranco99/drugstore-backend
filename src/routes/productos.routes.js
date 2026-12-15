import { Router } from "express";
import {
  obtenerProductos,
  obtenerResumen,
  obtenerProductoPorId,
  insertarProducto,
  editarProducto,
  ingresarStock,
  eliminarProducto,
  reactivarProducto,
  obtenerFavoritos,
  cambiarFavorito,
} from "../controllers/productos.controllers.js";

const router = Router();

// Rutas fijas primero
router.get("/productos-resumen", obtenerResumen);
router.get("/favoritos", obtenerFavoritos);

// Productos
router.get("/productos", obtenerProductos);
router.get("/productos/:id", obtenerProductoPorId);
router.post("/productos", insertarProducto);
router.put("/productos/:id", editarProducto);
router.delete("/productos/:id", eliminarProducto);
router.patch("/productos/:id/reactivar", reactivarProducto);
// Acciones sobre un producto
router.post("/productos/:id/ingreso", ingresarStock);
router.put("/productos/:id/favorito", cambiarFavorito);

export default router;