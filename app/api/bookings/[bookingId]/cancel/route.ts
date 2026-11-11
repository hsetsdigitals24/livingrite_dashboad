import { prisma } from '@/lib/prisma';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { sendCancellationEmail } from '@/lib/email';
import { findAccessibleBooking } from '@/lib/booking-access';

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const { bookingId } = await params;
    const session = await getServerSession(authOptions);

    // Owner/admin by any id, or anyone holding the provider booking id.
    const booking = await findAccessibleBooking(bookingId, session);

    if (!booking) {
      return NextResponse.json(
        { error: 'Booking not found' },
        { status: 404 }
      );
    }

    if (booking.status === 'CANCELLED') {
      return NextResponse.json(
        { error: 'Booking is already cancelled' },
        { status: 409 }
      );
    }

    if (booking.status === 'COMPLETED') {
      return NextResponse.json(
        { error: 'Completed bookings cannot be cancelled' },
        { status: 409 }
      );
    }

    // NOTE: this only updates our record. The event still exists in the
    // scheduling provider (Calendly) until it is cancelled there too.

    const updatedBooking = await prisma.booking.update({
      where: { id: booking.id },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
      },
    });

    // Send cancellation confirmation email
    try {
      await sendCancellationEmail(updatedBooking);
    } catch (emailError) {
      console.error('Failed to send cancellation email:', emailError);
      // Continue with response even if email fails
    }

    return NextResponse.json({
      success: true,
      booking: updatedBooking,
    });
  } catch (error) {
    console.error('Error cancelling booking:', error);
    return NextResponse.json(
      { error: 'Failed to cancel booking' },
      { status: 500 }
    );
  }
}
