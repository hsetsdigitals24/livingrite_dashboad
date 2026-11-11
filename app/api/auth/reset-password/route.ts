import { NextResponse } from "next/server";
import { issuePasswordReset } from "@/lib/password-reset";

const GENERIC_MESSAGE =
    "If an account exists for that email, a password reset link has been sent.";

export async function POST(request: Request) {
    try {
        const body = await request.json().catch(() => ({}));
        const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

        if (!email) {
            return NextResponse.json({ error: "Email is required" }, { status: 400 });
        }

        // Only send to registered users, but always return the same response so
        // the endpoint can't be used to discover which emails have accounts.
        try {
            await issuePasswordReset(email);
        } catch (err) {
            console.error("Password reset email failed:", err);
        }

        return NextResponse.json({ message: GENERIC_MESSAGE });
    } catch (error) {
        console.error("Password reset request error:", error);
        return NextResponse.json({ error: "Failed to process request" }, { status: 500 });
    }
}
