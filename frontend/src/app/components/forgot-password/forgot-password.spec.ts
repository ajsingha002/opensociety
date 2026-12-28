import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { ForgotPasswordComponent } from './forgot-password';
import { AuthService } from '../../services/auth.service';

describe('ForgotPasswordComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ForgotPasswordComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        {
          provide: AuthService,
          useValue: {
            requestPasswordReset: () =>
              of({ message: 'If an active account matches that email, a reset link was sent.' }),
          },
        },
      ],
    }).compileComponents();
  });

  it('submits valid email and switches to confirmation view', () => {
    const fixture = TestBed.createComponent(ForgotPasswordComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    cmp.form.controls.email.setValue('asha@example.com');
    cmp.onSubmit();

    expect(cmp.submitted()).toBe(true);
    expect(cmp.successMessage()).toContain('reset link');
  });
});
