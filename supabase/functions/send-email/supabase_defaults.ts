// Supabase Auth's built-in email subjects and bodies, used when a template is
// blank in the dashboard. Copied from supabase/auth internal/mailer/templatemailer
// (Dec 2026). Older projects may have been created with older default wording;
// the export previews show what will be sent.
export const DEFAULT_SUBJECTS: Record<string, string> = {
  "invite": "You've been invited",
  "confirmation": "Confirm your email address",
  "recovery": "Reset your password",
  "magic_link": "Your sign-in link",
  "email_change": "Confirm your new email address",
  "reauthentication": "{{ .Token }} is your verification code",
  "password_changed_notification": "Your password was changed",
  "email_changed_notification": "Your email address was changed",
  "phone_changed_notification": "Your phone number was changed",
  "identity_linked_notification": "A new sign-in method was linked to your account",
  "identity_unlinked_notification": "A sign-in method was removed from your account",
  "mfa_factor_enrolled_notification": "A new verification method was added to your account",
  "mfa_factor_unenrolled_notification": "A verification method was removed from your account"
};

export const DEFAULT_BODIES: Record<string, string> = {
  "invite": "<h2>You've been invited</h2>\n\n<p>You've been invited to create an account. Follow the link below to accept.</p>\n<p><a href=\"{{ .ConfirmationURL }}\">Accept invitation</a></p>",
  "confirmation": "<h2>Confirm your email address</h2>\n\n<p>Follow the link below to confirm this email address and finish signing up.</p>\n<p><a href=\"{{ .ConfirmationURL }}\">Confirm email address</a></p>\n",
  "recovery": "<h2>Reset your password</h2>\n\n<p>We received a request to reset your password. Follow the link below to choose a new one.</p>\n<p><a href=\"{{ .ConfirmationURL }}\">Reset password</a></p>\n<p>If you didn't request this, you can safely ignore this email.</p>",
  "magic_link": "<h2>Your sign-in link</h2>\n\n<p>Follow the link below to sign in. This link expires shortly and can only be used once.</p>\n<p><a href=\"{{ .ConfirmationURL }}\">Sign in</a></p>",
  "email_change": "<h2>Confirm your new email address</h2>\n\n<p>Follow the link below to confirm {{ .NewEmail }} as your new email address.</p>\n<p><a href=\"{{ .ConfirmationURL }}\">Confirm new email address</a></p>\n<p>If you didn't request this change, you can safely ignore this email.</p>",
  "reauthentication": "<h2>Your verification code</h2>\n\n<p>Use the code below to verify your identity. It expires shortly.</p>\n<p>{{ .Token }}</p>",
  "password_changed_notification": "<h2>Your password was changed</h2>\n\n<p>The password for your account was recently changed.</p>\n<p>If you didn't make this change, reset your password and contact support immediately.</p>\n",
  "email_changed_notification": "<h2>Your email address was changed</h2>\n\n<p>The email address for your account was changed from {{ .OldEmail }} to {{ .Email }}.</p>\n<p>If you didn't make this change, contact support immediately.</p>\n",
  "phone_changed_notification": "<h2>Your phone number was changed</h2>\n\n<p>The phone number for your account was changed from {{ .OldPhone }} to {{ .Phone }}.</p>\n<p>If you didn't make this change, contact support immediately.</p>\n",
  "identity_linked_notification": "<h2>A new sign-in method was linked</h2>\n\n<p>Your {{ .Provider }} account was linked as a new sign-in method for {{ .Email }}.</p>\n<p>If you didn't make this change, contact support immediately.</p>\n",
  "identity_unlinked_notification": "<h2>A sign-in method was removed</h2>\n\n<p>Your {{ .Provider }} account was removed as a sign-in method for {{ .Email }}.</p>\n<p>If you didn't make this change, contact support immediately.</p>\n",
  "mfa_factor_enrolled_notification": "<h2>A new verification method was added</h2>\n\n<p>Sign-in verification method {{ .FactorType }} was added to your account.</p>\n<p>If you didn't make this change, contact support immediately.</p>\n",
  "mfa_factor_unenrolled_notification": "<h2>A verification method was removed</h2>\n\n<p>Sign-in verification method {{ .FactorType }} was removed from your account.</p>\n<p>If you didn't make this change, contact support immediately.</p>\n"
};
