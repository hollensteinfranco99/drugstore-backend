CREATE TABLE empleados (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  dni VARCHAR(10) NOT NULL,
  fecha_nacimiento DATE NOT NULL,
  telefono VARCHAR(20),
  email VARCHAR(100),
  domicilio VARCHAR(150),
  fecha_ingreso DATE NOT NULL,
  cargo VARCHAR(30) NOT NULL,
  eliminado BOOLEAN NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX empleados_dni_unico
ON empleados (dni) WHERE eliminado = false;


CREATE TABLE usuarios (
  id SERIAL PRIMARY KEY,
  debe_cambiar_password BOOLEAN NOT NULL DEFAULT false,
  empleado_id INTEGER NOT NULL REFERENCES empleados(id),
  estado VARCHAR(10) NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo','inactivo')),
  nivel_acceso VARCHAR(20) NOT NULL CHECK (nivel_acceso IN ('Administrador','Vendedor')),
  usuario VARCHAR(50) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  eliminado BOOLEAN NOT NULL DEFAULT false
);

-- Un nombre de usuario único entre los NO eliminados, sin distinguir
-- mayúsculas (tu front ya hacía esa comparación con toLowerCase)
CREATE UNIQUE INDEX usuarios_usuario_activo_idx
  ON usuarios (LOWER(usuario))
  WHERE eliminado = false;

-- Un empleado, un usuario (entre los NO eliminados)
CREATE UNIQUE INDEX usuarios_empleado_activo_idx ON usuarios(empleado_id) WHERE eliminado = false;


CREATE TABLE categorias(
id SERIAL PRIMARY KEY,
descripcion VARCHAR(150) NOT NULL,
eliminado BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE productos (
  id SERIAL PRIMARY KEY,
  codigo VARCHAR(15) NOT NULL,          
  nombre VARCHAR(150) NOT NULL,         
  categoria_id INTEGER NOT NULL REFERENCES categorias(id),
  proveedor VARCHAR(150) NOT NULL,
  precio_costo NUMERIC(12, 2) NOT NULL CHECK (precio_costo >= 0),
  precio_venta NUMERIC(12, 2) NOT NULL CHECK (precio_venta >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  stock_minimo INTEGER NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
  imagen TEXT,                       
  eliminado BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE accesos_rapidos (
  id          SERIAL PRIMARY KEY,
  producto_id INTEGER NOT NULL REFERENCES productos(id),
  orden       INTEGER NOT NULL,
  UNIQUE (producto_id),
  UNIQUE (orden)
);

CREATE UNIQUE INDEX categoria_descripcion_unica
  ON categorias (LOWER(descripcion))
  WHERE eliminado = false;
  
CREATE UNIQUE INDEX codigo_producto_unico
ON productos (codigo) WHERE eliminado = false;

INSERT INTO categorias (descripcion) VALUES
  ('Bebida'), ('Golosina'), ('Panadería'), ('Snacks'), ('Limpieza'), ('Otros');


CREATE TABLE ventas (
  id          SERIAL PRIMARY KEY,
  fecha       TIMESTAMP NOT NULL DEFAULT now(),
  forma_pago  VARCHAR(20) NOT NULL
              CHECK (forma_pago IN ('efectivo', 'transferencia')),
  estado      VARCHAR(20) NOT NULL DEFAULT 'cobrado'
              CHECK (estado IN ('cobrado', 'anulada')),
  total       NUMERIC(12,2) NOT NULL,
  usuario_id  INTEGER REFERENCES usuarios(id)
);

CREATE TABLE detalle_ventas (
  id                    SERIAL PRIMARY KEY,
  venta_id              INTEGER NOT NULL REFERENCES ventas(id),
  producto_id           INTEGER NOT NULL REFERENCES productos(id),
  nombre_producto       VARCHAR(150) NOT NULL,
  cantidad              INTEGER NOT NULL CHECK (cantidad > 0),
  precio_costo_unitario NUMERIC(12,2) NOT NULL,
  precio_venta_unitario NUMERIC(12,2) NOT NULL,
  subtotal              NUMERIC(12,2) NOT NULL
);