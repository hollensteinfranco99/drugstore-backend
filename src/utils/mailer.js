import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

// Evita que un nombre con símbolos rompa el HTML del mail
const escapar = (texto) =>
  String(texto).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const enviarCodigoRecuperacion = async ({ para, nombre, codigo }) => {
  const primerNombre = escapar(String(nombre).trim().split(" ")[0]);

  const html = `
  <div style="background:#f3f4f6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
           style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="background:#f9b500;padding:20px;text-align:center;">
          <span style="font-size:20px;font-weight:bold;color:#1f1d17;">Aleman Market</span>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 24px;color:#1f1d17;">
          <p style="font-size:16px;margin:0 0 12px;">Hola ${primerNombre},</p>
          <p style="font-size:14px;line-height:1.5;margin:0 0 20px;color:#4b5563;">
            Recibimos un pedido para recuperar tu contraseña.
            Ingresá este código en la pantalla de recuperación:
          </p>
          <div style="background:#1f1d17;color:#f9b500;font-size:34px;font-weight:bold;
                      letter-spacing:8px;text-align:center;padding:16px;border-radius:10px;">
            ${codigo}
          </div>
          <p style="font-size:13px;text-align:center;margin:12px 0 24px;color:#6b7280;">
            Vence en 10 minutos.
          </p>
          <p style="font-size:12px;line-height:1.5;margin:0;color:#9ca3af;">
            Si no pediste este cambio, ignorá este mensaje: tu contraseña no se modificó.
          </p>
        </td>
      </tr>
    </table>
  </div>`;

  const { error } = await resend.emails.send({
    from: "Aleman Market <onboarding@resend.dev>",
    to: para,
    subject: "Tu código para recuperar tu contraseña",
    text: `Hola ${nombre}, tu código es ${codigo}. Vence en 10 minutos. Si no lo pediste, ignorá este mensaje.`,
    html,
  });

  // Resend no lanza excepción: devuelve el error, así que lo lanzamos nosotros
  if (error) throw new Error(error.message);
};