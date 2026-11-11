import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/api-auth';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireRole('ADMIN');
    if (auth.response) return auth.response;

    const email = req.nextUrl.searchParams.get('email');

    if (!email) {
      return NextResponse.json(
        { error: 'Email is required' },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.findFirst({
      where: {
        clientEmail: email,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (!booking) {
      return NextResponse.json(
        { error: 'No booking found' },
        { status: 404 }
      );
    }

    return NextResponse.json(booking);
  } catch (error) {
    console.error('Error fetching latest booking:', error);
    return NextResponse.json(
      { error: 'Failed to fetch booking' },
      { status: 500 }
    );
  }
}