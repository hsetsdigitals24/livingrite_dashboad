import { prisma } from '@/lib/prisma';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { BookingStatus } from '@prisma/client';
import { authOptions } from '@/lib/auth';
import { findAccessibleBooking } from '@/lib/booking-access';

export const dynamic = 'force-dynamic';

const MAX_INTAKE_FIELD_LENGTH = 5000;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const { bookingId } = await params;
    const session = await getServerSession(authOptions);

    const booking = await findAccessibleBooking(bookingId, session);
    if (!booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    return NextResponse.json(booking);
  } catch (error) {
    console.error('Error fetching booking:', error);
    return NextResponse.json({ error: 'Failed to fetch booking' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const { bookingId } = await params;
    const session = await getServerSession(authOptions);
    const isAdmin = session?.user?.role === 'ADMIN';
    const body = await req.json();

    const booking = await findAccessibleBooking(bookingId, session);
    if (!booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    const updateData: Record<string, unknown> = {};

    if (body.intakeForm !== undefined) {
      if (typeof body.intakeForm !== 'object' || body.intakeForm === null || Array.isArray(body.intakeForm)) {
        return NextResponse.json({ error: 'Invalid intake form' }, { status: 400 });
      }
      // Keep only string fields of sane length.
      const intake: Record<string, string> = {};
      for (const [key, value] of Object.entries(body.intakeForm)) {
        if (typeof value === 'string') intake[key] = value.slice(0, MAX_INTAKE_FIELD_LENGTH);
      }
      updateData.intakeFormData = intake;
    }

    if (body.serviceId !== undefined) {
      if (body.serviceId) {
        const service = await prisma.service.findUnique({
          where: { id: String(body.serviceId) },
          select: { id: true },
        });
        if (!service) {
          return NextResponse.json({ error: 'Service not found' }, { status: 400 });
        }
      }
      updateData.serviceId = body.serviceId || null;
    }

    // Status changes are an admin operation; clients cancel via the cancel route.
    if (body.status !== undefined) {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Only admins can change booking status' }, { status: 403 });
      }
      if (!Object.values(BookingStatus).includes(body.status)) {
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      }
      updateData.status = body.status;
      if (body.status === 'CANCELLED') updateData.cancelledAt = new Date();
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: 'No updatable fields supplied' }, { status: 400 });
    }

    const updatedBooking = await prisma.booking.update({
      where: { id: booking.id },
      data: updateData,
    });

    return NextResponse.json(updatedBooking);
  } catch (error) {
    console.error('Error updating booking:', error);
    return NextResponse.json({ error: 'Failed to update booking' }, { status: 500 });
  }
}
