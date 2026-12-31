import { prisma } from "@repo/db";
import { computeAvailableSpots, getApprovedEnrollmentCountsByInstanceIds } from "./availability";

/** Lecturas de los cursos de un negocio, para el panel y el conector. Quien llama ya controló el permiso. */

/** Los cursos propios, el último tocado primero, con sus inscripciones aprobadas (las que vendió este negocio). */
export async function cursosDelWorkspace(workspaceId: string) {
  const courses = await prisma.course.findMany({
    where: { workspaceId },
    select: {
      id: true,
      title: true,
      slug: true,
      status: true,
      deliveryMode: true,
      createdAt: true,
      updatedAt: true,
      _count: {
        select: {
          instances: true,
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
  const approvedCounts = await prisma.courseEnrollment.groupBy({
    by: ["courseId"],
    where: { workspaceId, paymentStatus: "APPROVED" },
    _count: { _all: true },
  });
  const approvedMap = new Map(approvedCounts.map((row) => [row.courseId, row._count._all]));
  return courses.map((course) => ({ ...course, approvedEnrollments: approvedMap.get(course.id) ?? 0 }));
}

/** Las ediciones con sus lugares: los ocupa toda inscripción aprobada, la haya vendido quien la haya vendido. */
export async function conLugares<T extends { id: string; capacity: number }>(instances: readonly T[]) {
  const approvedByInstance = await getApprovedEnrollmentCountsByInstanceIds(instances.map((i) => i.id));
  return instances.map((instance) => {
    const approvedEnrollments = approvedByInstance.get(instance.id) ?? 0;
    return { ...instance, approvedEnrollments, availableSpots: computeAvailableSpots(instance.capacity, approvedEnrollments) };
  });
}
