import express from "express";
import cors from "cors";
import morgan from "morgan";
import { PORT } from "./config.js";
import usuariosRoutes from "./routes/usuarios.routes.js";
import productosRoutes from "./routes/productos.routes.js";
import categoriasRoutes from "./routes/categoria.routes.js";
import ventasRoutes from "./routes/ventas.routes.js";
import reportesCalorRoutes from "./routes/reportes.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import authRoutes from "./routes/auth.routes.js";
import perfil from "./routes/perfil.routes.js";
import { verificarToken, soloAdministrador } from "./middlewares/auth.js";

const app = express();

app.use(cors());
app.use(morgan("dev"));
app.use(express.json({ limit: "2mb" }));

// Ruta de salud: solo sirve para que el despertador la visite.
// No toca la base de datos.
app.get("/salud", (req, res) => {
  res.json({ ok: true });
});

// 1. LOGIN: no pide token (si lo pidiera, nadie podría entrar)
app.use(authRoutes);

// 2. DESDE ACÁ, TODO PIDE TOKEN (hay que haber iniciado sesión)
app.use(verificarToken);

// 3. ADMINISTRADOR Y VENDEDOR
app.use(productosRoutes);
app.use(categoriasRoutes);
app.use(ventasRoutes);
app.use(perfil);

// 4. SOLO ADMINISTRADOR
// Todo lo que está debajo de esta línea es solo para administradores.
// Tiene que ir al final: si fuera antes, el vendedor no podría vender.
app.use(soloAdministrador);
app.use(usuariosRoutes);
app.use(reportesCalorRoutes);
app.use(dashboardRoutes);

app.listen(PORT);