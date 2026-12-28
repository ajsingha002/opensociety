import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { NavbarComponent } from './navbar';

describe('NavbarComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NavbarComponent],
      providers: [provideRouter([]), provideHttpClient()],
    }).compileComponents();
  });

  it('should create and toggle profile sheet', () => {
    const fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();
    const cmp = fixture.componentInstance;
    expect(cmp.isProfileOpen()).toBe(false);
    cmp.toggleProfile();
    expect(cmp.isProfileOpen()).toBe(true);
  });
});
