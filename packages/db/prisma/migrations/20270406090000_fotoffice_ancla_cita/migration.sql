-- «Mi día»: tareas modelo que cuentan desde la cita del trabajo (ancla CITA).
ALTER TABLE "FotofficeStageTaskTemplate" DROP CONSTRAINT IF EXISTS "FotofficeStageTaskTemplate_ancla_check";
ALTER TABLE "FotofficeStageTaskTemplate" ADD CONSTRAINT "FotofficeStageTaskTemplate_ancla_check" CHECK ("ancla" IN ('ETAPA', 'EVENTO', 'AL_CREAR', 'HECHO', 'SI_NO_HECHO', 'ANUAL', 'CITA'));
