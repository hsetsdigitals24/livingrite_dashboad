import type { Booking } from '@prisma/client';
import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';

/**
 * Resolve a booking for the public booking flow (intake form, manage/cancel).
 *
 * Access rules:
 * - ADMIN: any booking, by internal id or provider id.
 * - Signed-in owner: their own booking, by internal id or provider id.
 * - Anyone else: only by the provider-issued id (`calcomId`, which holds the
 *   random Calendly invitee UUID). That id is only known to the invitee — it
 *   comes from the Calendly redirect / confirmation — so it acts as a bearer
 *   token. Internal cuids are never accepted without a matching session.
 *
 * Returns null when the booking doesn't exist or the caller may not access it,
 * so callers respond 404 either way and ids can't be probed.
 */
export async function findAccessibleBooking(
  bookingId: string,
  session: Session | null
): Promise<Booking | null> {
  if (!bookingId) return null;

  const booking = await prisma.booking.findFirst({
    where: { OR: [{ id: bookingId }, { calcomId: bookingId }] },
  });
  if (!booking) return null;

  const user = session?.user;
  if (user?.role === 'ADMIN') return booking;
  if (user?.id && booking.userId === user.id) return booking;
  if (booking.calcomId === bookingId) return booking;

  return null;
}
