import { Router } from "express";
import { editarCategoria, eliminarCategoria, insertarCategoria, obtenerCategoriaPorId, obtenerCategorias, obtenerCategoriasOpciones } from "../controllers/categoria.controllers.js";

const router = Router();

router.get("/categoria", obtenerCategorias);
router.get("/categoria-opciones", obtenerCategoriasOpciones);
router.get("/categoria/:id", obtenerCategoriaPorId);
router.post("/categoria", insertarCategoria);
router.delete("/categoria/:id", eliminarCategoria);
router.put("/categoria/:id", editarCategoria);

export default router;