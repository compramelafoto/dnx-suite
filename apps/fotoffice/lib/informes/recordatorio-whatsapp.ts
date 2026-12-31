/**
 * Texto del botón «Recordar por WhatsApp» (Finanzas). Va CON variables: el servidor las completa
 * con los datos del contacto y del pedido (`lib/pedidos/envio.ts`). El enlace del pedido muestra
 * el plan de pagos, lo pagado y, si la organización lo tiene, el botón para pagar.
 */
export const TEXTO_RECORDATORIO_WHATSAPP = `¡Hola[si:nombre], [nombre][/si]! [si:organizacion]Te escribimos de [organizacion]. [/si]Te recordamos que quedó un saldo pendiente[si:pedido_saldo] de [pedido_saldo][/si][si:pedido_numero] del pedido N° [pedido_numero][/si]. Acá podés ver el detalle y los vencimientos: [pedido_enlace]

Si ya lo pagaste, avisanos así lo registramos. ¡Gracias!`;
