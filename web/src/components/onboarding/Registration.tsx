import useAuth from '@/hooks/useAuth';
import axios from '@/lib/axios.config';
import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Check, Eye, EyeOff, Loader, X } from 'lucide-react';
import { notifications } from '@mantine/notifications';

const passwordRules = [
    { label: 'At least 8 characters', test: (p: string) => p.length >= 8 },
    { label: 'At least 1 capital letter (A-Z)', test: (p: string) => /[A-Z]/.test(p) },
    { label: 'At least 1 digit (0-9)', test: (p: string) => /[0-9]/.test(p) },
    { label: 'At least 1 symbol (!@#$...)', test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

export default function Registration() {
    const { signingUp, signup } = useAuth();
    const [passwordValue, setPasswordValue] = useState('');
    const [showPassword, setShowPassword] = useState(false);

    // Wake up Render backend in the background while user fills out signup form
    useEffect(() => {
        axios.get('/').catch(() => {});
    }, []);

    const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);

        const firstName = form.get('firstName') as string;
        const lastName = form.get('lastName') as string;
        const stageName = form.get('stageName') as string;
        const email = form.get('email') as string;
        const phoneNumber = form.get('phoneNumber') as string;
        const password = form.get("password") as string;
        const website = (form.get('website') as string) || '';

        const failedRule = passwordRules.find((rule) => !rule.test(password));
        if (failedRule) {
            notifications.show({
                title: 'Weak Password',
                message: `Password requirement not met: ${failedRule.label}`,
                color: 'red'
            });
            return;
        }

        const agreed_to_terms = form.get('agreed_to_terms') as string;
        if (agreed_to_terms !== 'on') {
            notifications.show({
                message: 'You must agree to the terms of service to continue',
                color: 'red'
            })
            return;
        }
        signup({ firstName, lastName, stageName, email, phoneNumber, password, website });
    }

    return (
        <div
            className='bg-[#FEFAFF] rounded-2xl w-full flex flex-col items-center space-y-7 px-4 py-12'
        >
            <h2 className='text-2xl font-semibold'>Sign up for supported</h2>
            <p className='max-w-lg text-center'>Join now to share your art, upload pre-releases, and connect with fans who support you!</p>
            <form
                onSubmit={handleSubmit}
                className='w-full max-w-xl mx-auto space-y-6 pt-4 flex flex-col items-center'
            >
                {/* Honeypot field to catch automated spam bots */}
                <input
                    type='text'
                    name='website'
                    tabIndex={-1}
                    autoComplete='off'
                    aria-hidden='true'
                    style={{ position: 'absolute', left: '-9999px', opacity: 0, height: 0, width: 0 }}
                />
                <div className='grid gap-2 grid-cols-1 sm:grid-cols-2 w-full'>
                    <div className='grid gap-2'>
                        <Label htmlFor='firstName'>First Name</Label>
                        <Input
                            name='firstName'
                            placeholder='First Name'
                            required
                        />
                    </div>
                    <div className='grid gap-2'>
                        <Label htmlFor='lastName'>Last Name</Label>
                        <Input
                            name='lastName'
                            placeholder='Last Name'
                            required
                        />
                    </div>
                </div>
                <div className='grid gap-2 w-full'>
                    <Label htmlFor='stageName'>Stage Name</Label>
                    <Input
                        name='stageName'
                        placeholder='Your Stage Name or Artist Name'
                        minLength={2}
                        required
                    />
                </div>
                <div className='grid gap-2 w-full'>
                    <Label htmlFor='email'>Email</Label>
                    <Input
                        type='email'
                        name='email'
                        placeholder='Your email'
                        required
                    />
                </div>
                <div className='grid gap-2 w-full'>
                    <Label htmlFor='phoneNumber'>Phone Number</Label>
                    <Input
                        type='tel'
                        name='phoneNumber'
                        placeholder='Your phone number'
                        required
                    />
                </div>
                <div className='grid gap-2 w-full'>
                    <Label htmlFor='password'>Password</Label>
                    <div className='relative'>
                        <Input
                            type={showPassword ? 'text' : 'password'}
                            name='password'
                            minLength={8}
                            required
                            value={passwordValue}
                            onChange={(e) => setPasswordValue(e.target.value)}
                            placeholder='Choose a strong password'
                            className='pr-10'
                        />
                        <button
                            type='button'
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className='absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700'
                        >
                            {showPassword ? <EyeOff className='w-4 h-4' /> : <Eye className='w-4 h-4' />}
                        </button>
                    </div>
                    <ul className='grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1 text-xs'>
                        {passwordRules.map((rule) => {
                            const passed = rule.test(passwordValue);
                            return (
                                <li
                                    key={rule.label}
                                    className={`flex items-center gap-1.5 ${
                                        passed ? 'text-green-600' : 'text-gray-500'
                                    }`}
                                >
                                    {passed ? (
                                        <Check className='w-3.5 h-3.5 shrink-0' />
                                    ) : (
                                        <X className='w-3.5 h-3.5 shrink-0' />
                                    )}
                                    <span>{rule.label}</span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
                <div className='w-full flex items-center gap-x-2 pb-8'>
                    <Input
                        type='checkbox'
                        name='agreed_to_terms'
                        required
                        className='w-5 h-5'
                    />
                    <p>Yes, I understand and agree to the {" "}
                        <Link href='/agreement'>
                            <span className='text-primary'>SpedArt&apos;s User Agreement</span>
                        </Link>
                    </p>
                </div>
                <Button
                    type='submit'
                    disabled={signingUp}
                    className='px-10 min-w-44'>
                    {signingUp ? <Loader
                        color='white'
                        className='animate-spin'
                    /> : "Create my account"}
                </Button>
                <div>
                    <span>Already have an account? </span>
                    <Link className='text-primary' href={'/login'}>
                        Login
                    </Link>
                </div>
            </form>
        </div>
    )
}
