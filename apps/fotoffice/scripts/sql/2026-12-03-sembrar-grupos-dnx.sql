-- Siembra de grupos y columnas para DNX Estudio (workspace cmv5z6qxwwmmhf0q5gp8qja1j), 03/12/2026.
-- Generada con grupoDeNombreDeFlujo + faseDeVista, revisada a mano. Correr una vez, después de la migración 20270312090000.
-- EVENTOS    Base 360°
--     Por hacer                ← Coordinar operador de base y flete
--     Por hacer                ← Crear logo para marca de agua del evento
--     Captura                  ← Instalar base 360° en evento
-- EVENTOS    Cobertura y edición de Video de evento
--     Captura                  ← Capturar video
--     Backup y edición         ← Descarga/Backup de archivos
--     Backup y edición         ← Edición
--     Entrega                  ← Publicar en Drive
--     Entrega                  ← Compartir a cliente
--     Terminado                ← Finalizado
-- EVENTOS    Cobertura y edición de fotografía de evento
--     Captura                  ← Tomar fotografías
--     Backup y edición         ← Descarga / Backup de archivos
--     Backup y edición         ← Edición
--     Galería y elección       ← Publicación de galería Proof + Drive
--     Galería y elección       ← Seleccionar y copiar en Drive 10 o 20 fotos para post de RRSS
--     Entrega                  ← Compartir con cliente
--     Terminado                ← Finalizado
-- MOSTRADOR  Digitalización (VHS, CD, DVD, casetes)
-- DISENO     Diseño de invitación web
--     Pedido y material        ← Contacto con el cliente
--     Edición                  ← Diseñar la invitación
--     Esperando correcciones   ← Correcciones o entrega
-- DISENO     Edición de Videos para RRSS
--     Pedido y material        ← Subir material en Drive
--     Edición                  ← Edición de video
--     Edición                  ← Subir video editado
--     Esperando correcciones   ← Esperar correcciones
--     Edición                  ← Editar, corregir y subir video final
--     Entregado                ← Finalizado
-- DISENO     Edición de placa gráfica o diseño
--     Pedido y material        ← Subir material e indicaciones al Google Drive
--     Edición                  ← Edición de placa gráfica
--     Edición                  ← Subir placa gráfica
--     Esperando correcciones   ← Esperar correcciones
--     Edición                  ← Realizar correcciones
--     Entregado                ← Finalizado
-- EVENTOS    Evento Social - Edición de Video Final de Fiesta
--     Captura                  ← Tomar videos en evento
--     Backup y edición         ← Editar video
--     Backup y edición         ← Exportar
--     Entrega                  ← Copiar a pendrive
--     Terminado                ← Finalizado
-- EVENTOS    Evento Social - Fotografías como 2do fotógrafo
--     Captura                  ← Tomar fotografías como 2do fotógrafo
--     Backup y edición         ← Descarga / Backup / envío de fotografías
--     Terminado                ← Finalizado
-- EVENTOS    Fotolibro
--     Galería y elección       ← Esperar selección del cliente
--     Producción               ← Diseño de fotolibro
--     Galería y elección       ← Publicar galería del fotolibro
--     Galería y elección       ← Esperar aprobación
--     Galería y elección       ← Corregir diseño
--     Galería y elección       ← Aprobación final
--     Producción               ← Envío a impresión
--     Producción               ← Impresión de fotolibro
--     Entrega                  ← Entregar al cliente  [retira en el local]
--     Terminado                ← Finalizado
-- MOSTRADOR  Impresiones a laboratorio
-- MOSTRADOR  Impresión de Fotografías
-- EVENTOS    Impresión de Fotografías para Números de MESA
--     Backup y edición         ← Editar fotografías
--     Backup y edición         ← Editar en Photoshop e insertar número
--     Producción               ← Enviar por email al laboratorio
--     Entrega                  ← Retirar
--     Terminado                ← Finalizado
-- MOSTRADOR  Impresión en laboratorio
-- MOSTRADOR  Para retirar
-- MOSTRADOR  Pendrive
-- DISENO     Publicar Video en RRSS
--     Pedido y material        ← Subir video a la red social
--     Edición                  ← Redactar copy
--     Edición                  ← Diseñar miniatura/portada
--     Entregado                ← Publicar/programar
-- MOSTRADOR  Revelado de rollos
-- EVENTOS    Servicio de Proyección en Vivo Selpix
--     Por hacer                ← Configuración
--     Captura                  ← Verificar el día del evento
--     Entrega                  ← Enviar material por Drive
-- EVENTOS    Sesión Fotográfica
--     Captura                  ← Capturar imágenes
--     Backup y edición         ← Descarga / Backup
--     Backup y edición         ← Edición
--     Backup y edición         ← Exportación
--     Galería y elección       ← Publicar galería de pruebas
--     Galería y elección       ← Seleccionar y copiar en Drive 10 o 20 fotos para RRSS
--     Entrega                  ← Entrega al cliente (web/pendrive)
--     Terminado                ← Finalizado
-- EVENTOS    Stand de glitter
--     Por hacer                ← Configurar plataforma
BEGIN;
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Base 360°';
UPDATE "FotofficeStage" SET "fase" = 'POR_HACER' WHERE "id" = 'cmv60govh0012jm06uqje063e';
UPDATE "FotofficeStage" SET "fase" = 'POR_HACER' WHERE "id" = 'cmv60govh0013jm06ia8yvezg';
UPDATE "FotofficeStage" SET "fase" = 'CAPTURA' WHERE "id" = 'cmv60govh0014jm06tujsik9c';
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Cobertura y edición de Video de evento';
UPDATE "FotofficeStage" SET "fase" = 'CAPTURA' WHERE "id" = 'cmv60gowe001gjm06ij8nphwi';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gowe001hjm06ztallw2n';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gowe001ijm06wgsw3u5m';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGA' WHERE "id" = 'cmv60gowe001jjm06zxl4ftuj';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGA' WHERE "id" = 'cmv60gowe001kjm068my8evhd';
UPDATE "FotofficeStage" SET "fase" = 'TERMINADO' WHERE "id" = 'cmv60gowe001ljm06zpff7ekc';
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Cobertura y edición de fotografía de evento';
UPDATE "FotofficeStage" SET "fase" = 'CAPTURA' WHERE "id" = 'cmv60govt0017jm06j5to2ygf';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60govt0018jm06ak7msuan';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60govt0019jm0658pxto96';
UPDATE "FotofficeStage" SET "fase" = 'ELECCION' WHERE "id" = 'cmv60govt001ajm06tv1yl4vn';
UPDATE "FotofficeStage" SET "fase" = 'ELECCION' WHERE "id" = 'cmv60govt001bjm06y49hh7xl';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGA' WHERE "id" = 'cmv60govt001cjm0620yu6ohw';
UPDATE "FotofficeStage" SET "fase" = 'TERMINADO' WHERE "id" = 'cmv60govt001djm064iefgtug';
UPDATE "FotofficeCircuit" SET "grupo" = 'MOSTRADOR' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Digitalización (VHS, CD, DVD, casetes)';
UPDATE "FotofficeCircuit" SET "grupo" = 'DISENO' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Diseño de invitación web';
UPDATE "FotofficeStage" SET "fase" = 'MATERIAL' WHERE "id" = 'cmv60gowv001ojm06oq5hjqof';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60goww001qjm06id1yrenp';
UPDATE "FotofficeStage" SET "fase" = 'CORRECCIONES' WHERE "id" = 'cmv60goww001tjm065hpmn6zd';
UPDATE "FotofficeCircuit" SET "grupo" = 'DISENO' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Edición de Videos para RRSS';
UPDATE "FotofficeStage" SET "fase" = 'MATERIAL' WHERE "id" = 'cmv60goyp002cjm06805snboj';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60goyp002fjm06p7g6t4me';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60goyp002hjm06ni2fblld';
UPDATE "FotofficeStage" SET "fase" = 'CORRECCIONES' WHERE "id" = 'cmv60goyp002ijm06rh4arqvq';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60goyp002kjm069gs5cry8';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGADO' WHERE "id" = 'cmv60goyp002ljm06oal3tyg3';
UPDATE "FotofficeCircuit" SET "grupo" = 'DISENO' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Edición de placa gráfica o diseño';
UPDATE "FotofficeStage" SET "fase" = 'MATERIAL' WHERE "id" = 'cmv60goxx001yjm065t16gao3';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60goxx0021jm06ath3tit5';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60goxx0023jm06zzm297xa';
UPDATE "FotofficeStage" SET "fase" = 'CORRECCIONES' WHERE "id" = 'cmv60goxx0026jm06n7mrk4w3';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60goxx0028jm06jg34dbqv';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGADO' WHERE "id" = 'cmv60goxx0029jm066o2fmxrx';
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Evento Social - Edición de Video Final de Fiesta';
UPDATE "FotofficeStage" SET "fase" = 'CAPTURA' WHERE "id" = 'cmv60gozd002ojm060bt0f5qy';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gozd002pjm069xklpkqt';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60goze002rjm06eedeboj5';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGA' WHERE "id" = 'cmv60goze002sjm06ltzr9tlf';
UPDATE "FotofficeStage" SET "fase" = 'TERMINADO' WHERE "id" = 'cmv60goze002tjm06pbvtvm0j';
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Evento Social - Fotografías como 2do fotógrafo';
UPDATE "FotofficeStage" SET "fase" = 'CAPTURA' WHERE "id" = 'cmv60gozw002wjm06u37ohqoy';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gozw002xjm06vk8icb86';
UPDATE "FotofficeStage" SET "fase" = 'TERMINADO' WHERE "id" = 'cmv60gozw002yjm068g1j3exc';
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Fotolibro';
UPDATE "FotofficeStage" SET "fase" = 'ELECCION' WHERE "id" = 'cmv60gp080031jm06a8mfx5jx';
UPDATE "FotofficeStage" SET "fase" = 'PRODUCCION' WHERE "id" = 'cmv60gp080033jm06lpjjyeq7';
UPDATE "FotofficeStage" SET "fase" = 'ELECCION' WHERE "id" = 'cmv60gp080034jm06012td6t3';
UPDATE "FotofficeStage" SET "fase" = 'ELECCION' WHERE "id" = 'cmv60gp080036jm06zi7mntpd';
UPDATE "FotofficeStage" SET "fase" = 'ELECCION' WHERE "id" = 'cmv60gp080037jm066ucrjcwa';
UPDATE "FotofficeStage" SET "fase" = 'ELECCION' WHERE "id" = 'cmv60gp080039jm06tnwnk306';
UPDATE "FotofficeStage" SET "fase" = 'PRODUCCION' WHERE "id" = 'cmv60gp08003ajm06bqv7cv5f';
UPDATE "FotofficeStage" SET "fase" = 'PRODUCCION' WHERE "id" = 'cmv60gp08003bjm063xxlg5qi';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGA', "retiraEnLocal" = true WHERE "id" = 'cmv60gp08003djm06ofsut0yt';
UPDATE "FotofficeStage" SET "fase" = 'TERMINADO' WHERE "id" = 'cmv60gp08003ejm06a4hft3xi';
UPDATE "FotofficeCircuit" SET "grupo" = 'MOSTRADOR' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Impresiones a laboratorio';
UPDATE "FotofficeCircuit" SET "grupo" = 'MOSTRADOR' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Impresión de Fotografías';
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Impresión de Fotografías para Números de MESA';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gp1n003ojm06kbyan5zh';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gp1n003pjm06ko7prwgm';
UPDATE "FotofficeStage" SET "fase" = 'PRODUCCION' WHERE "id" = 'cmv60gp1n003qjm065n4zj5g3';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGA' WHERE "id" = 'cmv60gp1n003rjm06t9f4q5v9';
UPDATE "FotofficeStage" SET "fase" = 'TERMINADO' WHERE "id" = 'cmv60gp1n003sjm06z8ieyte9';
UPDATE "FotofficeCircuit" SET "grupo" = 'MOSTRADOR' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Impresión en laboratorio';
UPDATE "FotofficeCircuit" SET "grupo" = 'MOSTRADOR' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Para retirar';
UPDATE "FotofficeCircuit" SET "grupo" = 'MOSTRADOR' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Pendrive';
UPDATE "FotofficeCircuit" SET "grupo" = 'DISENO' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Publicar Video en RRSS';
UPDATE "FotofficeStage" SET "fase" = 'MATERIAL' WHERE "id" = 'cmv60gp3m004djm061elih2oy';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gp3m004fjm06670sizfj';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gp3m004gjm068dga7t4r';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGADO' WHERE "id" = 'cmv60gp3m004ijm06cn4zavfe';
UPDATE "FotofficeCircuit" SET "grupo" = 'MOSTRADOR' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Revelado de rollos';
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Servicio de Proyección en Vivo Selpix';
UPDATE "FotofficeStage" SET "fase" = 'POR_HACER' WHERE "id" = 'cmv60gp46004mjm06hvw6t6qk';
UPDATE "FotofficeStage" SET "fase" = 'CAPTURA' WHERE "id" = 'cmv60gp46004wjm063ktmn4vw';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGA' WHERE "id" = 'cmv60gp47004xjm06nlgmnkh6';
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Sesión Fotográfica';
UPDATE "FotofficeStage" SET "fase" = 'CAPTURA' WHERE "id" = 'cmv60gp4o0050jm066nn0iq9w';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gp4o0051jm061jzxm8nw';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gp4o0052jm0603xm1gap';
UPDATE "FotofficeStage" SET "fase" = 'EDICION' WHERE "id" = 'cmv60gp4o0053jm06j6mx89mf';
UPDATE "FotofficeStage" SET "fase" = 'ELECCION' WHERE "id" = 'cmv60gp4o0054jm066ak62k2w';
UPDATE "FotofficeStage" SET "fase" = 'ELECCION' WHERE "id" = 'cmv60gp4o0055jm0691c4jml6';
UPDATE "FotofficeStage" SET "fase" = 'ENTREGA' WHERE "id" = 'cmv60gp4o0056jm06o3gj0tni';
UPDATE "FotofficeStage" SET "fase" = 'TERMINADO' WHERE "id" = 'cmv60gp4o0057jm06l73c6h8s';
UPDATE "FotofficeCircuit" SET "grupo" = 'EVENTOS' WHERE "workspaceId" = 'cmv5z6qxwwmmhf0q5gp8qja1j' AND "kind" = 'TRABAJO' AND "name" = 'Stand de glitter';
UPDATE "FotofficeStage" SET "fase" = 'POR_HACER' WHERE "id" = 'cmv60gp5a005ajm06vy5gbnzs';
COMMIT;
