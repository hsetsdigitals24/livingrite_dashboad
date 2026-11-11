import { randomBytes } from "crypto";
import { sendPasswordResetEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";

/**
 * Create a single-use, 1-hour password reset token for an existing user and
 * email them the link. Exported so registration can reuse it for accounts that
 * were created without a password (e.g. from a booking or contact form).
 */
export async function issuePasswordReset(email: string): Promise<void> {
    const user = await prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
        select: { email: true },
    });
    if (!user?.email) return;

    // Invalidate any outstanding tokens so only the newest link works.
    await prisma.passwordResetToken.updateMany({
        where: { email: user.email, isUsed: false },
        data: { isUsed: true },
    });

    const { token } = await prisma.passwordResetToken.create({
        data: {
            email: user.email,
            token: randomBytes(32).toString("hex"),
            expiresAt: new Date(Date.now() + 3600 * 1000), // 1 hour
        },
    });

    const resetLink = `${process.env.NEXTAUTH_URL}/auth/reset-password/${token}`;
    await sendPasswordResetEmail(user.email, resetLink);
}
