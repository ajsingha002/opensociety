import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-forgot-password',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './forgot-password.html',
})
export class ForgotPasswordComponent {
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);

  readonly isSubmitting = signal(false);
  readonly submitted = signal(false);
  readonly successMessage = signal('');
  readonly errorMessage = signal('');

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });

  hasError(error?: string): boolean {
    const c = this.form.controls.email;
    if (!c.invalid || !(c.touched || c.dirty)) return false;
    return error ? !!c.errors?.[error] : true;
  }

  onSubmit(): void {
    if (this.form.invalid || this.isSubmitting()) {
      this.form.markAllAsTouched();
      return;
    }

    this.isSubmitting.set(true);
    this.errorMessage.set('');

    this.authService.requestPasswordReset(this.form.controls.email.value.trim()).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        this.submitted.set(true);
        this.successMessage.set(
          res.message ||
            'If an active account matches that email, a password reset link has been sent.',
        );
      },
      error: (err) => {
        this.isSubmitting.set(false);
        const msg = err?.error?.message;
        this.errorMessage.set(
          Array.isArray(msg) ? msg.join('. ') : msg || 'Unable to process request right now.',
        );
      },
    });
  }
}
