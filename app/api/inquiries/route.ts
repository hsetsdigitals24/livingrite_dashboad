import { NextRequest, NextResponse } from 'next/server';
import {
  createInquiry,
  getInquiries,
  getInquiryById,
  getInquiryFunnelStats,
} from '@/lib/inquiry';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/inquiries
 * Create a new inquiry
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, phone, inquirySource, subject, message, notes } = body;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

    // Validate required fields
    if (!name || typeof name !== 'string' || !name.trim() || !email) {
      return NextResponse.json(
        { error: 'Name and email are required' },
        { status: 400 }
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Invalid email address' }, { status: 400 });
    }
    if (typeof message === 'string' && message.length > 5000) {
      return NextResponse.json({ error: 'Message is too long' }, { status: 400 });
    }

    const session = await getServerSession(authOptions);
    const isAdmin = session?.user?.role === 'ADMIN';

    // Work out which user the inquiry belongs to:
    // - A signed-in client submitting their own inquiry -> themselves.
    // - Admins logging a lead, and anonymous visitors using the public contact
    //   form -> the user matching the inquiry email (created if new).
    // The client-supplied `userId` is never trusted.
    let finalUserId: string;
    if (session?.user?.id && !isAdmin) {
      finalUserId = session.user.id;
    } else {
      const existing = await prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true },
      });
      finalUserId =
        existing?.id ??
        (
          await prisma.user.create({
            data: { email, name: name.trim(), phone: phone || null, role: 'CLIENT' },
            select: { id: true },
          })
        ).id;
    }

    const inquiry = await createInquiry({
      userId: finalUserId,
      name: name.trim(),
      email,
      phone: phone || null,
      inquirySource: inquirySource || 'website_form',
      subject: subject || null,
      message: message || null,
      // Internal notes are admin-only.
      notes: isAdmin ? notes || null : null,
    });

    return NextResponse.json(inquiry, { status: 201 });
  } catch (error) {
    console.error('Error creating inquiry:', error);
    return NextResponse.json(
      { error: 'Failed to create inquiry' },
      { status: 500 }
    );
  }
}

/**
 * GET /api/inquiries
 * Get inquiries with filtering and pagination
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireRole('ADMIN');
    if (auth.response) return auth.response;

    const searchParams = req.nextUrl.searchParams;
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '10');
    const status = searchParams.get('status') || undefined;
    const search = searchParams.get('search') || '';
    const stats = searchParams.get('stats') === 'true';

    // If stats requested, return funnel stats instead
    if (stats) {
      const funnelStats = await getInquiryFunnelStats();
      return NextResponse.json(funnelStats);
    }

    const result = await getInquiries(page, limit, status as any, search);
    return NextResponse.json(result);
  } catch (error) {
    console.error('Error fetching inquiries:', error);
    return NextResponse.json(
      { error: 'Failed to fetch inquiries' },
      { status: 500 }
    );
  }
}
