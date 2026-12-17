-- ===================== USUARIOS =====================
CREATE TABLE usuarios (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    dni VARCHAR(10) NOT NULL,
    telefono VARCHAR(20) NOT NULL,
    domicilio VARCHAR(150) NOT NULL,
    fecha_ingreso DATE NOT NULL,
    cargo VARCHAR(30) NOT NULL,
    estado VARCHAR(15) NOT NULL DEFAULT 'habilitado',
    email VARCHAR(100) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    debe_cambiar_password BOOLEAN NOT NULL DEFAULT FALSE,
    codigo_hash TEXT,
    codigo_expira TIMESTAMPTZ,
    codigo_intentos INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT usuarios_cargo_check
        CHECK (cargo IN ('Encargado', 'Vendedor')),

    CONSTRAINT usuarios_estado_check
        CHECK (estado IN ('habilitado', 'inhabilitado'))
);

CREATE UNIQUE INDEX usuarios_dni_idx ON usuarios (dni);
CREATE UNIQUE INDEX usuarios_email_idx ON usuarios (LOWER(email));

-- ===================== CATEGORIAS =====================
CREATE TABLE categorias (
    id SERIAL PRIMARY KEY,
    descripcion VARCHAR(150) NOT NULL,
    eliminado BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE UNIQUE INDEX categoria_descripcion_unica
ON categorias (LOWER(descripcion))
WHERE eliminado = FALSE;

-- ===================== PRODUCTOS =====================
CREATE TABLE productos (
    id SERIAL PRIMARY KEY,
    codigo VARCHAR(15) NOT NULL,
    nombre VARCHAR(150) NOT NULL,
    categoria_id INTEGER NOT NULL,
    precio_costo NUMERIC(12,2) NOT NULL,
    precio_venta NUMERIC(12,2) NOT NULL,
    stock INTEGER NOT NULL DEFAULT 0,
    stock_minimo INTEGER NOT NULL DEFAULT 0,
    imagen TEXT,
    eliminado BOOLEAN NOT NULL DEFAULT FALSE,
    favorito BOOLEAN NOT NULL DEFAULT FALSE,

    CONSTRAINT productos_categoria_id_fkey
        FOREIGN KEY (categoria_id) REFERENCES categorias (id),
    CONSTRAINT productos_precio_costo_check CHECK (precio_costo >= 0),
    CONSTRAINT productos_precio_venta_check CHECK (precio_venta >= 0),
    CONSTRAINT productos_stock_check CHECK (stock >= 0),
    CONSTRAINT productos_stock_minimo_check CHECK (stock_minimo >= 0)
);

CREATE UNIQUE INDEX codigo_producto_unico
ON productos (codigo)
WHERE eliminado = FALSE;

CREATE INDEX productos_categoria_idx ON productos (categoria_id);

-- ===================== VENTAS =====================
CREATE TABLE ventas (
    id SERIAL PRIMARY KEY,
    fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    forma_pago VARCHAR(20) NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'cobrado',
    total NUMERIC(12,2) NOT NULL,
    usuario_id INTEGER NOT NULL,

    CONSTRAINT ventas_usuario_id_fkey
        FOREIGN KEY (usuario_id) REFERENCES usuarios (id),
    CONSTRAINT ventas_estado_check
        CHECK (estado IN ('cobrado', 'anulada')),
    CONSTRAINT ventas_forma_pago_check
        CHECK (forma_pago IN ('efectivo', 'transferencia')),
    CONSTRAINT ventas_total_check CHECK (total >= 0)
);

CREATE INDEX ventas_usuario_idx ON ventas (usuario_id);
CREATE INDEX ventas_fecha_idx ON ventas (fecha);

-- ===================== DETALLE DE VENTAS =====================
CREATE TABLE detalle_ventas (
    id SERIAL PRIMARY KEY,
    venta_id INTEGER NOT NULL,
    producto_id INTEGER NOT NULL,
    nombre_producto VARCHAR(150) NOT NULL,
    cantidad INTEGER NOT NULL,
    precio_costo_unitario NUMERIC(12,2) NOT NULL,
    precio_venta_unitario NUMERIC(12,2) NOT NULL,
    subtotal NUMERIC(12,2) NOT NULL,

    CONSTRAINT detalle_ventas_producto_id_fkey
        FOREIGN KEY (producto_id) REFERENCES productos (id),
    CONSTRAINT detalle_ventas_venta_id_fkey
        FOREIGN KEY (venta_id) REFERENCES ventas (id),
    CONSTRAINT detalle_ventas_cantidad_check CHECK (cantidad > 0),
    CONSTRAINT detalle_ventas_precios_check
        CHECK (precio_costo_unitario >= 0 AND precio_venta_unitario >= 0 AND subtotal >= 0)
);

CREATE INDEX detalle_ventas_venta_idx ON detalle_ventas (venta_id);
CREATE INDEX detalle_ventas_producto_idx ON detalle_ventas (producto_id);s