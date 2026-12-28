import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AmenitiesService } from '../amenities.service';
import { AuthService } from '../../services/auth.service';
import { Amenity } from '../../core/models/society.models';

@Component({
  selector: 'app-amenity-list',
  imports: [DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './amenity-list.html',
  styleUrls: ['./amenity-list.scss'],
})
export class AmenityListComponent implements OnInit {
  private readonly service = inject(AmenitiesService);
  readonly authService = inject(AuthService);

  readonly amenities = signal<Amenity[]>([]);
  readonly isLoading = signal(true);
  readonly errorMessage = signal('');

  ngOnInit(): void {
    this.loadAmenities();
  }

  loadAmenities(): void {
    this.isLoading.set(true);
    this.errorMessage.set('');
    this.service.getAmenities().subscribe({
      next: (data) => {
        this.amenities.set(data);
        this.isLoading.set(false);
      },
      error: (err) => {
        this.errorMessage.set(
          err?.error?.message || 'Could not load amenities. Please try again.',
        );
        this.isLoading.set(false);
      },
    });
  }

  formatHours(start?: string, end?: string): string {
    if (!start || !end) return '07:00 – 21:00';
    return `${this.formatTime12(start)} – ${this.formatTime12(end)}`;
  }

  private formatTime12(hhmm: string): string {
    const [hStr, mStr] = hhmm.split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 || 12;
    return m === 0 ? `${hour12} ${suffix}` : `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
  }
}
