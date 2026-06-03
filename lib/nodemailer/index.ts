import nodemailer, { type Transporter } from 'nodemailer';
import {WELCOME_EMAIL_TEMPLATE, NEWS_SUMMARY_EMAIL_TEMPLATE} from "@/lib/nodemailer/templates";

// Lazy singleton — created on first use so importing this module
// does not eagerly open SMTP connections (which breaks `next build`
// page-data collection when credentials are absent/invalid).
let _transporter: Transporter | null = null;
let _verified = false;

const getTransporter = (): Transporter => {
    if (_transporter) return _transporter;

    if (!process.env.NODEMAILER_EMAIL || !process.env.NODEMAILER_PASSWORD) {
        console.warn('⚠️ NODEMAILER_EMAIL or NODEMAILER_PASSWORD is not set. Email functionality will not work.');
    }

    _transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
            user: process.env.NODEMAILER_EMAIL!,
            pass: process.env.NODEMAILER_PASSWORD!,
        },
        // Add connection timeout and retry options
        pool: true,
        maxConnections: 1,
        maxMessages: 3,
    });

    // Verify connection on first creation (fire-and-forget); do NOT
    // do this at module load time.
    if (!_verified) {
        _verified = true;
        _transporter.verify((error) => {
            if (error) {
                console.error('❌ Nodemailer transporter verification failed:', error);
            } else {
                console.log('✅ Nodemailer transporter is ready to send emails');
            }
        });
    }

    return _transporter;
};

// Proxy exposes the same shape as the previous eager `transporter`
// export — property access (e.g. `transporter.sendMail`) is forwarded
// to the lazily-constructed real transporter. Tests can still mock
// the whole module via `vi.mock('@/lib/nodemailer', ...)`.
export const transporter = new Proxy({} as Transporter, {
    get(_target, prop, receiver) {
        const real = getTransporter() as unknown as Record<string | symbol, unknown>;
        const value = real[prop as string];
        return typeof value === 'function'
            ? (value as (...args: unknown[]) => unknown).bind(real)
            : value;
    },
});

export const sendWelcomeEmail = async ({ email, name, intro }: WelcomeEmailData) => {
    try {
        if (!process.env.NODEMAILER_EMAIL || !process.env.NODEMAILER_PASSWORD) {
            throw new Error('Email credentials not configured');
        }

        const htmlTemplate = WELCOME_EMAIL_TEMPLATE
            .replace('{{name}}', name)
            .replace('{{intro}}', intro);

        const mailOptions = {
            from: `"Openstock" <${process.env.NODEMAILER_EMAIL}>`,
            to: email,
            subject: `Welcome to Openstock - your open-source stock market toolkit!`,
            text: 'Thanks for joining Openstock, an initiative by open dev society',
            html: htmlTemplate,
        }

        const info = await getTransporter().sendMail(mailOptions);
        console.log('✅ Welcome email sent successfully:', info.messageId);
        return info;
    } catch (error) {
        console.error('❌ Failed to send welcome email:', error);
        throw error;
    }
}

export const sendNewsSummaryEmail = async (
    { email, date, newsContent }: { email: string; date: string; newsContent: string }
) => {
    try {
        if (!process.env.NODEMAILER_EMAIL || !process.env.NODEMAILER_PASSWORD) {
            throw new Error('Email credentials not configured');
        }

        const htmlTemplate = NEWS_SUMMARY_EMAIL_TEMPLATE
            .replace('{{date}}', date)
            .replace('{{newsContent}}', newsContent);

        const mailOptions = {
            from: `"Openstock" <${process.env.NODEMAILER_EMAIL}>`,
            to: email,
            subject: `📈 Market News Summary Today - ${date}`,
            text: `Today's market news summary from Openstock`,
            html: htmlTemplate,
        };

        const info = await getTransporter().sendMail(mailOptions);
        console.log('✅ News summary email sent successfully:', info.messageId);
        return info;
    } catch (error) {
        console.error('❌ Failed to send news summary email:', error);
        throw error;
    }
};
