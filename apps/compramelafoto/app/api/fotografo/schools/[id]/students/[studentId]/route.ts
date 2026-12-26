import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string; studentId: string }>;
};

function parseId(raw: string): number | null {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  return id;
}

/**
 * DELETE /api/fotografo/schools/[id]/students/[studentId]
 * Baja de un alumno desde la ficha de la escuela (sólo el fotógrafo dueño).
 * Es una baja lógica, igual que la del organizador: el alumno deja de aparecer en el padrón,
 * en sus álbumes y en la matrícula, pero no se borra nada. Si tiene compras, no se permite.
 */
export async function DELETE(_req: NextRequest, { params }: RouteContext) {
  try {
    const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
    if (error || !user) {
      return NextResponse.json({ error: error || "No autorizado" }, { status: 401 });
    }

    const { id, studentId: studentIdRaw } = await params;
    const schoolId = parseId(id);
    const studentId = parseId(studentIdRaw);
    if (!schoolId || !studentId) {
      return NextResponse.json({ error: "Parámetros inválidos" }, { status: 400 });
    }

    const owned = await prisma.school.findUnique({
      where: { id: schoolId },
      select: { id: true, ownerId: true },
    });
    if (!owned || owned.ownerId !== user.id) {
      return NextResponse.json({ error: "Escuela no encontrada" }, { status: 404 });
    }

    const student = await prisma.schoolStudent.findFirst({
      where: { id: studentId, schoolId },
      select: {
        id: true,
        preCompraOrders: { select: { id: true }, take: 1 },
        albumRosterEntries: {
          where: { isActive: true },
          select: {
            id: true,
            preCompraOrders: { select: { id: true }, take: 1 },
          },
          take: 100,
        },
      },
    });
    if (!student) {
      return NextResponse.json({ error: "Alumno no encontrado" }, { status: 404 });
    }

    const hasOrders =
      student.preCompraOrders.length > 0 ||
      student.albumRosterEntries.some((entry) => entry.preCompraOrders.length > 0);
    if (hasOrders) {
      return NextResponse.json(
        { error: "Este alumno tiene compras asociadas y no puede eliminarse." },
        { status: 409 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.albumStudentRosterEntry.updateMany({
        where: { studentId, schoolId },
        data: { isActive: false },
      });
      await tx.studentEnrollment.updateMany({
        where: { studentId, schoolId },
        data: { status: "INACTIVE" },
      });
      await tx.schoolStudent.update({
        where: { id: studentId },
        data: { isActive: false },
      });
    });

    console.log("[fotografo] school_student_deleted", {
      schoolId,
      photographerUserId: user.id,
      studentId,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/fotografo/schools/[id]/students/[studentId]:", err);
    return NextResponse.json({ error: "Error eliminando alumno" }, { status: 500 });
  }
}
