import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { ResetPasswordComponent } from './reset-password';
import { AuthService } from '../../services/auth.service';

describe('ResetPasswordComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ResetPasswordComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: () => 'valid-token-123' } } },
        },
        {
          provide: AuthService,
          useValue: {
            validateResetToken: () => of({ valid: true }),
            resetPassword: () => of({ message: 'Password updated.' }),
          },
        },
      ],
    }).compileComponents();
  });

  it('validates reset token on load and checks password confirmation match', () => {
    const fixture = TestBed.createComponent(ResetPasswordComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    expect(cmp.validating()).toBe(false);
    expect(cmp.tokenValid()).toBe(true);

    cmp.form.setValue({ newPassword: 'NewPassword1', confirmPassword: 'Different1' });
    expect(cmp.form.invalid).toBe(true);

    cmp.form.setValue({ newPassword: 'NewPassword1', confirmPassword: 'NewPassword1' });
    expect(cmp.form.valid).toBe(true);
    cmp.onSubmit();
    expect(cmp.completed()).toBe(true);
  });
});
