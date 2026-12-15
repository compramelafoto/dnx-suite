# Presentación del conector ComprameLaFoto al directorio de Claude

Se carga en **claude.ai/directory/manage → «MCP connector»**. La tiene que hacer Daniel con su cuenta: hay que aceptar siete declaraciones de política de Anthropic.

## Datos técnicos

| Campo | Valor |
|---|---|
| URL del servidor | `https://www.compramelafoto.com/api/mcp` |
| Transporte | Streamable HTTP |
| Autenticación | OAuth 2.1 con PKCE (S256) y registro dinámico de clientes |
| Metadatos OAuth | `https://www.compramelafoto.com/.well-known/oauth-authorization-server` y `/.well-known/oauth-protected-resource` |
| Redirección permitida | `https://claude.ai/api/mcp/auth_callback` (y claude.com) |
| Herramientas | 6, todas de solo lectura (`readOnlyHint: true`), con título |

## Datos de la ficha

- **Nombre:** ComprameLaFoto
- **Ícono:** `https://www.compramelafoto.com/conector-claude-icono.png` (512 × 512)
- **Documentación:** `https://www.compramelafoto.com/blog/conectar-compramelafoto-con-claude`
- **Política de privacidad:** `https://www.compramelafoto.com/privacidad#claude`
- **Contacto de soporte:** el correo de contacto de ComprameLaFoto (el mismo de la política de privacidad)
- **Sitio:** `https://www.compramelafoto.com`

**Descripción corta (una línea):**
Consultá tus ventas, álbumes y pedidos de ComprameLaFoto con preguntas en lenguaje normal.

**Descripción larga:**
ComprameLaFoto es la plataforma argentina donde los fotógrafos venden las fotos de sus eventos y de sus campañas escolares. Con este conector, el fotógrafo le pregunta a Claude cómo viene su negocio y recibe la respuesta con sus datos reales: cuánto vendió en el día, la semana, el mes o los últimos tres meses, qué parte de la gente que intentó comprar terminó comprando, qué álbumes vencen pronto y venden poco, qué pedidos quedaron sin pagar y cuáles fueron sus últimas ventas. Claude también le marca hasta cinco oportunidades concretas para vender más. El conector solo lee: no modifica nada ni envía mensajes, y nunca muestra el correo ni el teléfono de los compradores.

**Ejemplos de uso (en español):**
1. «¿Cuánto vendí en los últimos 30 días y cuánta gente abandonó la compra?»
2. «¿Qué álbumes vencen esta semana y cuánto vendieron?»
3. «¿Qué puedo hacer esta semana para vender más?»
4. «¿Tengo pedidos sin pagar? ¿Cuánto dinero suman?»
5. «Escribime un mensaje para el grupo de padres avisando que el álbum de la colación vence el viernes, con el enlace.»

**Herramientas:**

| Nombre | Título | Qué hace |
|---|---|---|
| `resumen_de_ventas` | Resumen de ventas | Ventas pagadas del período, ticket promedio, conversión, abandonos y dinero recuperado (1, 7, 30 o 90 días) |
| `oportunidades_de_venta` | Oportunidades para vender más | Hasta 5 oportunidades ordenadas por importancia |
| `listar_albumes` | Mis álbumes | Álbumes con enlace, vencimiento, pedidos iniciados y pagos, y monto vendido |
| `detalle_album` | Detalle de un álbum | Ventas, packs, interesados y avisos de un álbum |
| `pedidos_sin_pagar` | Pedidos sin pagar | Pedidos iniciados sin pagar, con monto y álbum |
| `ventas_recientes` | Ventas recientes | Últimos pedidos pagados |

## Cuenta de prueba para la revisión de Anthropic

Si la revisión humana pide una cuenta, conviene crear un fotógrafo de prueba con un par de álbumes y ventas de prueba, en lugar de dar una cuenta real. Pendiente de decidir con Daniel.
