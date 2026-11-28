import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import useAuth from "@/hooks/useAuth";
import { notifications } from "@mantine/notifications";
import { LuEye, LuEyeOff } from "react-icons/lu";
import { FormEvent, useState } from "react";

export default function Login() {
	const { login, loggingIn } = useAuth();

	const [email, setEmail] = useState<string>();
	const [password, setPassword] = useState<string>();
	const [showPassword, setShowPassword] = useState(false);

	const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();

		const trimmedEmail = (email || "").trim();
		if (!trimmedEmail || !password) {
			notifications.show({
				message: "Please enter your email (or username) and password",
				color: "red",
			});
			return;
		}

		login(trimmedEmail, password);
	};
	return (
		<>
			<form
				onSubmit={handleSubmit}
				className="w-full min-h-screen flex items-center justify-center"
			>
				<Card className="w-full max-w-sm">
					<CardHeader>
						<CardTitle className="text-2xl">Login</CardTitle>
						<CardDescription>
							Enter your admin email or username below to sign in.
						</CardDescription>
					</CardHeader>
					<CardContent className="grid gap-4">
						<div className="grid gap-2">
							<Label htmlFor="email">Email or Username</Label>
							<Input
								id="email"
								type="text"
								placeholder="admin@spedart.com"
								required
								onChange={(e) => setEmail(e?.target?.value)}
							/>
						</div>
						<div className="grid gap-2">
							<Label htmlFor="password">Password</Label>
							<div className="relative">
								<Input
									id="password"
									type={showPassword ? "text" : "password"}
									required
									className="pr-10"
									onChange={(e) => setPassword(e?.target?.value)}
								/>
								<button type="button" className="absolute inset-y-0 right-0 flex items-center px-2" onClick={() => setShowPassword(!showPassword)} tabIndex={-1}>
									{showPassword ? <LuEyeOff /> : <LuEye />}
								</button>
							</div>
						</div>
					</CardContent>
					<CardFooter>
						<Button
							type="submit"
							className="w-full"
							disabled={loggingIn}
						>
							{loggingIn ? "Signing in..." : "Sign in"}
						</Button>
					</CardFooter>
				</Card>
			</form>
		</>
	);
}
