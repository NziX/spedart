import Image from "next/image"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import useAuth from "@/hooks/useAuth"
import { generatePageTitle } from "@/lib/utils"
import { Check, Eye, EyeOff, Loader, X } from "lucide-react"
import Head from "next/head"
import { FormEvent, useState } from "react"
import { useRecoilValue } from "recoil"
import { activeResetPasswordStepState } from "@/atoms"
import { notifications } from "@mantine/notifications"

export default function ForgotPassword() {
    const activeResetPasswordStep = useRecoilValue(activeResetPasswordStepState);

    return (
        <>
            <Head>
                <title>{generatePageTitle("Reset Password")}</title>
            </Head>
            <div className="w-full lg:grid lg:min-h-screen lg:grid-cols-2  ">
                <div className="flex items-center justify-center py-12">
                    {activeResetPasswordStep === "email" && <EnterEmail />}
                    {activeResetPasswordStep === "code" && <VerifyCode />}
                    {activeResetPasswordStep === "password" && <SetNewPassword />}
                </div>
                <div className="hidden bg-muted lg:block">
                    <Image
                        src="/security.jpg"
                        alt="Image"
                        width="1920"
                        height="1080"
                        className="h-full w-full object-cover dark:brightness-[0.2] dark:grayscale"
                    />
                </div>
            </div>
        </>

    )
}



const EnterEmail = () => {
    const { sendResetCode, sendingResetCode } = useAuth();

    const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const email = form.get("email") as string;
        sendResetCode(email);
    }

    return (
        <div className="mx-auto grid w-[350px] gap-6">
            <div className="grid gap-2">
                <h1 className="text-3xl font-bold">Reset Passwrod</h1>
                <p className="text-muted-foreground">
                    Enter your email address to receive a reset code
                </p>
            </div>
            <form
                onSubmit={handleSubmit}
                className="grid gap-4">
                <div className="grid gap-2">
                    <Label htmlFor="email">Email</Label>
                    <Input
                        id="email"
                        type="email"
                        name="email"
                        placeholder="m@example.com"
                        required
                    />
                </div>

                <Button
                    disabled={sendingResetCode}
                    type="submit" className="w-full min-w-44">
                    {sendingResetCode ? <Loader
                        color="white"
                        className="animate-spin"
                    /> : "Send Reset Code"}
                </Button>
            </form>
        </div>
    )
}


const VerifyCode = () => {
    const { verifyCode, verifyingCode } = useAuth();

    const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const code = form.get("code") as string;
        verifyCode(code);
    }

    return (
        <div className="mx-auto grid w-[350px] gap-6">
            <div className="grid gap-2">
                <h1 className="text-3xl font-bold">Verify Code</h1>
                <p className="text-muted-foreground">
                    Enter the code sent to your email address
                </p>
            </div>
            <form
                onSubmit={handleSubmit}
                className="grid gap-4">
                <div className="grid gap-2">
                    <Label htmlFor="code">Code</Label>
                    <Input
                        id="code"
                        type="text"
                        name="code"
                        placeholder="123456"
                        required
                        maxLength={6}
                        minLength={6}
                    />
                </div>

                <Button
                    disabled={verifyingCode}
                    type="submit" className="w-full min-w-44">
                    {verifyingCode ? <Loader
                        color="white"
                        className="animate-spin"
                    /> : "Verify Code"}
                </Button>
            </form>
        </div>
    )
}

const passwordRules = [
    { label: 'At least 8 characters', test: (p: string) => p.length >= 8 },
    { label: 'At least 1 capital letter (A-Z)', test: (p: string) => /[A-Z]/.test(p) },
    { label: 'At least 1 digit (0-9)', test: (p: string) => /[0-9]/.test(p) },
    { label: 'At least 1 symbol (!@#$...)', test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

const SetNewPassword = () => {
    const { setNewPassword, settingNewPassword } = useAuth();
    const [passwordValue, setPasswordValue] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [showRepeatPassword, setShowRepeatPassword] = useState(false);

    const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const password = form.get("password") as string;
        const repeatPassword = form.get("repeat_password") as string;
        const failedRule = passwordRules.find((rule) => !rule.test(password));
        if (failedRule) {
            notifications.show({
                title: 'Weak Password',
                message: `Password requirement not met: ${failedRule.label}`,
                color: 'red'
            });
            return;
        }
        if (password !== repeatPassword) {
            notifications.show({
                message: 'Passwords do not match',
                color: 'red'
            });
            return;
        }
        setNewPassword(password);
    }

    return (
        <div className="mx-auto grid w-[350px] gap-6">
            <div className="grid gap-2">
                <h1 className="text-3xl font-bold">Set New Password</h1>
                <p className="text-muted-foreground">
                    Enter your new password
                </p>
            </div>
            <form
                onSubmit={handleSubmit}
                className="grid gap-4">
                <div className="grid gap-2">
                    <Label htmlFor="password">Password</Label>
                    <div className="relative">
                        <Input
                            id="password"
                            type={showPassword ? "text" : "password"}
                            name="password"
                            placeholder="********"
                            required
                            minLength={8}
                            value={passwordValue}
                            onChange={(e) => setPasswordValue(e.target.value)}
                            className="pr-10"
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                        >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                    </div>
                    <ul className="grid grid-cols-1 gap-1 pt-1 text-xs">
                        {passwordRules.map((rule) => {
                            const passed = rule.test(passwordValue);
                            return (
                                <li
                                    key={rule.label}
                                    className={`flex items-center gap-1.5 ${
                                        passed ? "text-green-600" : "text-gray-500"
                                    }`}
                                >
                                    {passed ? (
                                        <Check className="w-3.5 h-3.5 shrink-0" />
                                    ) : (
                                        <X className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                    <span>{rule.label}</span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
                <div className="grid gap-2">
                    <Label htmlFor="repeatPassword">Repeat Password</Label>
                    <div className="relative">
                        <Input
                            id="repeatPassword"
                            type={showRepeatPassword ? "text" : "password"}
                            name="repeat_password"
                            placeholder="********"
                            required
                            minLength={8}
                            className="pr-10"
                        />
                        <button
                            type="button"
                            onClick={() => setShowRepeatPassword((prev) => !prev)}
                            aria-label={showRepeatPassword ? "Hide password" : "Show password"}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                        >
                            {showRepeatPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                    </div>
                </div>

                <Button
                    disabled={settingNewPassword}
                    type="submit" className="w-full min-w-44">
                    {settingNewPassword ? <Loader
                        color="white"
                        className="animate-spin"
                    /> : "Set New Password"}
                </Button>
            </form>
        </div>
    )
}