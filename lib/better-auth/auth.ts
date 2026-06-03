import { betterAuth } from "better-auth";
import {mongodbAdapter} from "better-auth/adapters/mongodb";
import {connectToDatabase} from "@/database/mongoose";
import {nextCookies} from "better-auth/next-js";
import { sendPasswordResetEmail } from "@/lib/nodemailer/reset-password";


type AuthInstance = ReturnType<typeof betterAuth>;

let authInstance: AuthInstance | null = null;
let authPromise: Promise<AuthInstance> | null = null;


export const getAuth = async (): Promise<AuthInstance> => {
    if (authInstance) {
        return authInstance;
    }
    if (authPromise) {
        return authPromise;
    }

    authPromise = (async () => {
        const mongoose = await connectToDatabase();
        const db = mongoose.connection;
        const database = db.db;

        if (!db || !database) {
            throw new Error("MongoDB connection not found!");
        }

        authInstance = betterAuth({
            database: mongodbAdapter(database),
            secret: process.env.BETTER_AUTH_SECRET,
            baseURL: process.env.BETTER_AUTH_URL,
            emailAndPassword: {
                enabled: true,
                disableSignUp: false,
                requireEmailVerification: false,
                minPasswordLength: 8,
                maxPasswordLength: 128,
                autoSignIn: true,
                sendResetPassword: async ({ user, url }) => {
                    void sendPasswordResetEmail({
                        email: user.email,
                        name: user.name,
                        resetUrl: url,
                    }).catch((error) => {
                        console.error('Failed to queue password reset email:', error);
                    });
                },
            },
            plugins: [nextCookies()],
        });

        return authInstance;
    })();

    try {
        return await authPromise;
    } catch (err) {
        // Allow retry on next call
        authPromise = null;
        throw err;
    }
};

// Lazy proxy so importing this module does NOT eagerly connect to
// MongoDB. The previous top-level `await getAuth()` caused
// `next build` page-data collection to fail when no DB was reachable.
//
// Usage shape preserved: callers do `auth.api.getSession(...)` or
// `auth.api.signInEmail(...)`. The proxy resolves `getAuth()` lazily
// when a method is actually invoked.
type AnyFn = (...args: unknown[]) => unknown;

const makeNamespaceProxy = (namespace: string) =>
    new Proxy(
        {},
        {
            get(_t, methodName: string | symbol) {
                if (typeof methodName === 'symbol') return undefined;
                return async (...args: unknown[]) => {
                    const real = await getAuth();
                    const ns = (real as unknown as Record<string, Record<string, AnyFn>>)[namespace];
                    const fn = ns?.[methodName as string];
                    if (typeof fn !== 'function') {
                        throw new Error(`auth.${namespace}.${String(methodName)} is not a function`);
                    }
                    return fn.apply(ns, args);
                };
            },
        }
    );

export const auth = new Proxy(
    {},
    {
        get(_t, prop: string | symbol) {
            if (prop === 'api') return makeNamespaceProxy('api');
            if (typeof prop === 'symbol') return undefined;
            // Fallback for any other property — resolve lazily and proxy.
            return makeNamespaceProxy(prop as string);
        },
    }
) as AuthInstance;
