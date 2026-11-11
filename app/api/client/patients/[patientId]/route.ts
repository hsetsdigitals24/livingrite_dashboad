import { prisma } from "@/lib/prisma";
import { NextRequest, NextResponse } from "next/server";
import { requireRole, requirePatientAccess } from "@/lib/api-auth";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ patientId: string }> }
) {
  try {
    const auth = await requireRole("CLIENT");
    if (auth.response) return auth.response;
    const { session } = auth;

    const { patientId } = await params;

    const accessDenied = await requirePatientAccess(patientId, session.user.id);
    if (accessDenied) return accessDenied;

    // Get detailed patient information. Limits below cap worst-case payload size —
    // older records are still available via dedicated history endpoints.
    const patient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: {
        vitals: {
          orderBy: { recordedAt: "desc" },
          take: 30,
        },
        dailyLogs: {
          orderBy: { date: "desc" },
          take: 14,
          include: {
            sleepData: true,
            morningVitals: true,
            eveningVitals: true,
            physicalActivity: {
              include: { workouts: true },
            },
            nutritionData: {
              include: { meals: true },
            },
            mentalHealthData: true,
            cognitivePerformance: true,
            environmentalExposure: true,
            womenHealth: true,
            glucoseMonitoring: true,
          },
        },
        labResults: {
          orderBy: { date: "desc" },
          take: 20,
        },
        medicalAppointments: {
          orderBy: { date: "desc" },
          take: 20,
        },
        bookings: {
          orderBy: { scheduledAt: "desc" },
          take: 20,
          include: {
            payment: true,
            service: true,
          },
        },
        files: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
        familyMembers: true,
        caregivers: {
          include: {
            caregiver: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
              },
            },
          },
        },
      },
    });

    if (!patient) {
      return NextResponse.json({ error: "Patient not found" }, { status: 404 });
    }

    return NextResponse.json(patient);
  } catch (error) {
    console.error("Error fetching patient details:", error);
    return NextResponse.json(
      { error: "Failed to fetch patient details" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ patientId: string }> }
) {
  try {
    const auth = await requireRole('CLIENT');
    if (auth.response) return auth.response;
    const { session } = auth;

    const { patientId } = await params;

    // Editing requires EDIT/FULL_ACCESS — VIEW-only family members can't write.
    const accessDenied = await requirePatientAccess(patientId, session.user.id, { write: true });
    if (accessDenied) return accessDenied;

    const data = await req.json();

    // Only touch fields that were actually sent, so a partial update can't
    // wipe out e.g. the date of birth.
    const fields = [
      'firstName', 'lastName', 'email', 'phone', 'biologicalGender', 'heightCm',
      'weightKg', 'timezone', 'medicalConditions', 'medications',
      'emergencyContact', 'emergencyPhone',
    ] as const;
    const updateData: Record<string, unknown> = {};
    for (const field of fields) {
      if (data[field] !== undefined) updateData[field] = data[field];
    }
    if (data.dateOfBirth !== undefined) {
      updateData.dateOfBirth = data.dateOfBirth ? new Date(data.dateOfBirth) : null;
    }

    const patient = await prisma.patient.update({
      where: { id: patientId },
      data: updateData,
    });

    return NextResponse.json(patient, { status: 200 });
  } catch (error) {
    console.error('Error updating patient:', error);
    return NextResponse.json(
      { error: 'Failed to update patient' },
      { status: 500 }
    );
  }
}
