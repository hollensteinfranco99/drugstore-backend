import { Router } from "express";
import { obtenerUsuarios,  obtenerUsuarioPorId, insertarUsuario,editarUsuario } from "../controllers/usuarios.controllers.js";

const router = Router();

router.get("/usuarios", obtenerUsuarios);
router.get("/usuarios/:id", obtenerUsuarioPorId);
router.post("/usuarios", insertarUsuario);
router.put("/usuarios/:id", editarUsuario);


export default router;
