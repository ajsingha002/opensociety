import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';

const passwordMatchValidator: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const next = group.get('newPassword')?.value;
  const confirm = group.get('confirmPassword')?.value;
  if (!next || !confirm) return null;
  return next === confirm ? null : { passwordMismatch: true };
};

@Component({
  selector: 'app-reset-password',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reset-password.html',
})
export class ResetPasswordComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly authService = inject(AuthService);

  readonly token = signal('');
  readonly validating = signal(true);
  readonly tokenValid = signal(false);
  readonly isSubmitting = signal(false);
  readonly completed = signal(false);
  readonly showPassword = signal(false);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');

  readonly form = this.fb.nonNullable.group(
    {
      newPassword: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(20)]],
      confirmPassword: ['', [Validators.required]],
    },
    { validators: passwordMatchValidator },
  );

  ngOnInit(): void {
    const rawToken = this.route.snapshot.queryParamMap.get('token')?.trim() || '';
    this.token.set(rawToken);

    if (!rawToken) {
      this.validating.set(false);
      this.tokenValid.set(false);
      return;
    }

    this.authService.validateResetToken(rawToken).subscribe({
      next: (res) => {
        this.validating.set(false);
        this.tokenValid.set(res.valid);
      },
      error: () => {
        this.validating.set(false);
        this.tokenValid.set(false);
      },
    });
  }

  togglePassword(): void {
    this.showPassword.update((v) => !v);
  }

  hasFieldError(field: 'newPassword' | 'confirmPassword', error?: string): boolean {
    const c = this.form.controls[field];
    if (!c.invalid || !(c.touched || c.dirty)) return false;
    return error ? !!c.errors?.[error] : true;
  }

  hasMismatch(): boolean {
    const confirm = this.form.controls.confirmPassword;
    return !!(this.form.errors?.['passwordMismatch'] && (confirm.touched || confirm.dirty));
  }

  onSubmit(): void {
    if (this.form.invalid || !this.token() || this.isSubmitting()) {
      this.form.markAllAsTouched();
      return;
    }

    this.isSubmitting.set(true);
    this.errorMessage.set('');

    this.authService
      .resetPassword(this.token(), this.form.controls.newPassword.value)
      .subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          this.completed.set(true);
          this.successMessage.set(
            res.message || 'Your password has been reset. You can now sign in.',
          );
        },
        error: (err) => {
          this.isSubmitting.set(false);
          const msg = err?.error?.message;
          this.errorMessage.set(
            Array.isArray(msg) ? msg.join('. ') : msg || 'Reset link is invalid or has expired.',
          );
        },
      });
  }
}
