import { prisma } from '@/lib/prisma';
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { requireRole } from '@/lib/api-auth';


// Generate a random 12-character alphanumeric code
function generateCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 12; i++) {
    code += chars.charAt(crypto.randomInt(chars.length));
  }
  return code;
}

export async function GET() {
  try {
    const auth = await requireRole('ADMIN');
    if (auth.response) return auth.response;

    const codes = await prisma.adminSignupCode.findMany({
      select: {
        id: true,
        code: true,
        createdAt: true,
        expiresAt: true,
        isUsed: true,
        usedBy: true,
        usedAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return NextResponse.json(codes);
  } catch (error) {
    console.error('Error fetching codes:', error);
    return NextResponse.json(
      { error: 'Failed to fetch codes' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireRole('ADMIN');
    if (auth.response) return auth.response;
    const { session } = auth;

    const body = await req.json().catch(() => ({}));
    const parsedDays = Number(body?.expiryDays ?? 30);
    const expiryDays =
      Number.isFinite(parsedDays) && parsedDays > 0 ? Math.min(parsedDays, 365) : 30;

    // Generate unique code
    let code = generateCode();
    let existingCode = await prisma.adminSignupCode.findUnique({
      where: { code },
    });

    // Retry if code already exists (highly unlikely)
    while (existingCode) {
      code = generateCode();
      existingCode = await prisma.adminSignupCode.findUnique({
        where: { code },
      });
    }

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + expiryDays);

    const newCode = await prisma.adminSignupCode.create({
      data: {
        code,
        expiresAt,
        createdBy: session.user.email || session.user.id,
      },
      select: {
        id: true,
        code: true,
        createdAt: true,
        expiresAt: true,
        isUsed: true,
        usedBy: true,
        usedAt: true,
      },
    });

    return NextResponse.json(newCode);
  } catch (error) {
    console.error('Error generating code:', error);
    return NextResponse.json(
      { error: 'Failed to generate code' },
      { status: 500 }
    );
  }
}
