import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { Wing } from '../../core/models/society.models';

function minAgeValidator(minAge: number): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    if (!control.value) return null;
    const today = new Date();
    const parts = String(control.value).split('-').map(Number);
    if (parts.length !== 3) return null;
    const [year, month, day] = parts;
    let age = today.getFullYear() - year;
    const monthDiff = today.getMonth() + 1 - month;
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
      age--;
    }
    return age >= minAge ? null : { minAge: { required: minAge, actual: age } };
  };
}

@Component({
  selector: 'app-register',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './register.html',
  styleUrl: './register.scss',
})
export class RegisterComponent {
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly wings: Wing[] = ['A', 'B', 'C', 'D', 'E', 'F'];
  readonly errorMessage = signal('');
  readonly isSubmitting = signal(false);
  readonly showPassword = signal(false);

  readonly registerForm = this.fb.group({
    username: ['', [Validators.required, Validators.minLength(3)]],
    firstName: ['', [Validators.required, Validators.maxLength(50)]],
    middleName: [''],
    lastName: ['', [Validators.required, Validators.maxLength(50)]],
    dob: ['', [Validators.required, minAgeValidator(13)]],
    residenceStatus: ['RESIDING_OWNER', Validators.required],
    wing: ['', Validators.required],
    flatNumber: [null as number | null, [Validators.required, Validators.min(1)]],
    email: ['', [Validators.required, Validators.email]],
    phoneNumber: ['', [Validators.required, Validators.pattern('^[0-9]{10}$')]],
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(20)]],
  });

  togglePassword(): void {
    this.showPassword.update((v) => !v);
  }

  hasError(field: string, error?: string): boolean {
    const control = this.registerForm.get(field);
    if (!control || !control.invalid || !(control.touched || control.dirty)) return false;
    return error ? !!control.errors?.[error] : true;
  }

  onSubmit(): void {
    this.errorMessage.set('');
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    this.isSubmitting.set(true);
    const raw = this.registerForm.getRawValue();
    const payload: Record<string, unknown> = {
      ...raw,
      flatNumber: Number(raw.flatNumber),
    };
    if (!raw.middleName?.trim()) {
      delete payload['middleName'];
    }

    this.authService.signup(payload).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        void this.router.navigate(['/login'], { queryParams: { registered: 'pending' } });
      },
      error: (err) => {
        this.isSubmitting.set(false);
        const msg = err?.error?.message;
        this.errorMessage.set(
          Array.isArray(msg) ? msg.join('. ') : msg || 'Registration failed. Please try again.',
        );
      },
    });
  }
}
