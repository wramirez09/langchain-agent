"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { useState } from "react";

export type SignupPlan = "free" | "paid";

interface SubscribeButtonProps {
    email: string;
    name: string;
    disabled: boolean;
    /** Which plan this button starts. Defaults to the paid subscription. */
    plan?: SignupPlan;
}

export function SubscribeButton({ email, disabled, name, plan = "paid" }: SubscribeButtonProps) {
    const [isLoading, setIsLoading] = useState(false);

    const handleSubscribe = async () => {
        if (isLoading) return;

        setIsLoading(true);
        try {
            const params = new URLSearchParams({
                email,
                name,
                plan,
            });
            window.location.href = `/auth/accept-terms?${params.toString()}`;
        } catch (err: unknown) {
            console.error("Navigation error:", err);
            const errorMessage = err instanceof Error ? err.message : "An unknown error occurred";
            alert(`Error: ${errorMessage}`);
        } finally {
            setIsLoading(false);
        }
    };

    const isFree = plan === "free";

    return (
        <Button
            // Sits inside the sign-up <form>; without this it also submits it.
            type="button"
            onClick={handleSubscribe}
            disabled={disabled || isLoading}
            aria-busy={isLoading}
            size={"lg"}
            variant={isFree ? "outline" : "default"}
            className={cn(
                "w-full",
                !isFree &&
                    "bg-gradient-to-b from-blue-500 to-blue-600 text-white dark:shadow-[0_0_32px_rgba(59,130,246,0.35)]",
            )}
        >
            {isLoading ? "Processing..." : isFree ? "Start free" : "Subscribe"}
        </Button>
    );
}
