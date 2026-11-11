import { NextRequest, NextResponse } from "next/server"
import { hash } from "bcryptjs"
import { prisma } from "@/lib/prisma"
import { sendSignupAcknowledgementEmail, sendVerificationEmail } from "@/lib/email"
import { z } from "zod"
import crypto from "crypto"
import { issuePasswordReset } from "@/lib/password-reset"


export const dynamic = 'force-dynamic'

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
  role: z.enum(["ADMIN", "CAREGIVER", "CLIENT"]).default("CLIENT"),
  verificationCode: z.string().optional(),
  title: z.enum(["RN", "DR"]).optional(), // For caregivers: Registered Nurse or Doctor
})

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()

    const parsed = registerSchema.parse(body)
    const { password, name, role, verificationCode, title } = parsed
    const email = parsed.email.trim().toLowerCase()

    // Verify caregiver is on allow list
    if (role === "CAREGIVER") {
      const allowListEntry = await prisma.caregiverAllowList.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
      })

      if (!allowListEntry || allowListEntry.status !== "APPROVED") {
        return NextResponse.json(
          { error: "Caregiver registration requires admin approval. Please contact the administrator." },
          { status: 403 }
        )
      }

      if (!title) {
        return NextResponse.json(
          { error: "Title (RN or DR) is required for caregiver registration" },
          { status: 400 }
        )
      }
    }

    // Verify admin signup code for ADMIN registrations
    if (role === "ADMIN") {
      if (!verificationCode) {
        return NextResponse.json(
          { error: "Admin signup code is required" },
          { status: 400 }
        )
      }

      const codeRecord = await prisma.adminSignupCode.findUnique({
        where: { code: verificationCode },
      })

      if (!codeRecord) {
        return NextResponse.json(
          { error: "Invalid signup code" },
          { status: 400 }
        )
      }

      if (codeRecord.isUsed) {
        return NextResponse.json(
          { error: "Signup code has already been used" },
          { status: 400 }
        )
      }

      if (new Date(codeRecord.expiresAt) < new Date()) {
        return NextResponse.json(
          { error: "Signup code has expired" },
          { status: 400 }
        )
      }
    }

    const existingUser = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    })

    if (existingUser) {
      // Accounts created automatically (from a booking or the contact form)
      // have no password. Rather than blocking signup forever — or letting
      // whoever registers first take the account over — email the owner a
      // link to set their password.
      if (!existingUser.password && existingUser.role === "CLIENT" && role === "CLIENT") {
        try {
          await issuePasswordReset(email)
        } catch (err) {
          console.error("Failed to send set-password email:", err)
        }
        return NextResponse.json(
          {
            error:
              "An account already exists for this email (created when you booked or contacted us). We've emailed you a link to set your password.",
          },
          { status: 409 }
        )
      }
      return NextResponse.json(
        { error: "User already exists" },
        { status: 409 }
      )
    }

    // Claim the admin signup code atomically so two registrations can't both
    // use the same single-use code.
    if (role === "ADMIN" && verificationCode) {
      const claimed = await prisma.adminSignupCode.updateMany({
        where: { code: verificationCode, isUsed: false, expiresAt: { gt: new Date() } },
        data: { isUsed: true, usedBy: email, usedAt: new Date() },
      })
      if (claimed.count === 0) {
        return NextResponse.json(
          { error: "Signup code has already been used" },
          { status: 400 }
        )
      }
    }
    
    const hashedPassword = await hash(password, 12)

    const user = await prisma.user.create({
      data: {
        email,
        name,
        password: hashedPassword,
        role,
        emailVerifiedFlag: false,
      },
    })
    
    // Create CaregiverProfile if role is CAREGIVER
    if (role === "CAREGIVER") {
      await prisma.caregiverProfile.create({
        data: {
          userId: user.id,
          title: title as "RN" | "DR",
        },
      })
    }
    
    // Create verification token (24 hour expiry)
    const verificationToken = crypto.randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000) // 24 hours
    
    await prisma.verificationToken.create({
      data: {
        identifier: email,
        token: verificationToken,
        expires: expiresAt,
      },
    });

    // Send verification email
    try {
      await sendVerificationEmail(email, name, verificationToken)
    } catch (emailError) {
      console.error('Failed to send verification email:', emailError)
      // Continue with signup even if email fails
    }
    
    const { password: _, ...userWithoutPassword } = user
        
    return NextResponse.json(userWithoutPassword, { status: 201 })
  } catch (error) {
    if (!(error instanceof z.ZodError)) console.error("Registration error:", error)
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid input", details: error.errors },
        { status: 400 }
      )
    }

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    )
  }
}
