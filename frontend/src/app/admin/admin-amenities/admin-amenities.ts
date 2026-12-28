import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminService } from '../admin.service';
import { AdminAmenity, AmenityBlockage, QuotaPeriod } from '../../core/models/society.models';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

@Component({
  selector: 'app-admin-amenities',
  imports: [DatePipe, FormsModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-amenities.html',
  host: {
    '(document:keydown.escape)': 'closeModals()',
  },
})
export class AdminAmenitiesComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  private readonly fb = inject(FormBuilder);

  readonly amenities = signal<AdminAmenity[]>([]);
  readonly isLoading = signal(true);
  readonly expandedId = signal<string | null>(null);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');
  readonly busy = signal(false);

  // Create Amenity Sheet
  readonly showCreateModal = signal(false);
  readonly createForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(100)]],
    location: [''],
    description: [''],
    capacity: [1, [Validators.required, Validators.min(1), Validators.max(500)]],
    slotDuration: [30, [Validators.required, Validators.min(15), Validators.max(240)]],
    operationalStart: ['07:00', Validators.required],
    operationalEnd: ['21:00', Validators.required],
    openWindowDays: [1, [Validators.required, Validators.min(0), Validators.max(90)]],
    openWindowTime: ['19:00', Validators.required],
    penaltyHours: [1, [Validators.required, Validators.min(0), Validators.max(72)]],
    penaltyDays: [2, [Validators.required, Validators.min(0), Validators.max(90)]],
    weekendPenaltyDays: [14, [Validators.required, Validators.min(0), Validators.max(90)]],
  });

  // Edit forms for currently expanded amenity
  readonly editDetailsForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(100)]],
    location: [''],
    description: [''],
    capacity: [1, [Validators.required, Validators.min(1), Validators.max(500)]],
  });

  readonly editConfigForm = this.fb.nonNullable.group({
    slotDuration: [30, [Validators.required, Validators.min(15), Validators.max(240)]],
    operationalStart: ['07:00', Validators.required],
    operationalEnd: ['21:00', Validators.required],
    openWindowDays: [1, [Validators.required, Validators.min(0), Validators.max(90)]],
    openWindowTime: ['19:00', Validators.required],
    penaltyHours: [1, [Validators.required, Validators.min(0), Validators.max(72)]],
    penaltyDays: [2, [Validators.required, Validators.min(0), Validators.max(90)]],
    weekendPenaltyDays: [14, [Validators.required, Validators.min(0), Validators.max(90)]],
  });

  // Inline new quota / blockage state
  readonly newQuotaLimit = signal(1);
  readonly newQuotaPeriod = signal<QuotaPeriod>('DAY');

  readonly newBlockageType = signal<'DAILY' | 'WEEKLY' | 'SPECIFIC'>('DAILY');
  readonly newBlockageDay = signal(0);
  readonly newBlockageDate = signal('');
  readonly newBlockageStart = signal('13:00');
  readonly newBlockageEnd = signal('15:00');
  readonly newBlockageReason = signal('');

  // Delete confirmation state
  readonly deleteTarget = signal<AdminAmenity | null>(null);
  readonly deleteConflictCount = signal<number | null>(null);

  readonly dayOptions = DAY_NAMES.map((label, value) => ({ label, value }));

  ngOnInit(): void {
    this.loadAmenities();
  }

  loadAmenities(keepExpandedId?: string | null): void {
    this.isLoading.set(true);
    this.adminService.getAdminAmenities().subscribe({
      next: (data) => {
        this.amenities.set(data);
        this.isLoading.set(false);
        const targetId = keepExpandedId ?? this.expandedId();
        if (targetId) {
          const found = data.find((a) => a.id === targetId);
          if (found) {
            this.populateEditForms(found);
          } else {
            this.expandedId.set(null);
          }
        }
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.message || 'Could not load amenities.');
        this.isLoading.set(false);
      },
    });
  }

  toggleExpand(amenity: AdminAmenity): void {
    if (this.expandedId() === amenity.id) {
      this.expandedId.set(null);
      return;
    }
    this.expandedId.set(amenity.id);
    this.populateEditForms(amenity);
  }

  private populateEditForms(amenity: AdminAmenity): void {
    this.editDetailsForm.reset({
      name: amenity.name,
      location: amenity.location ?? '',
      description: amenity.description ?? '',
      capacity: amenity.capacity ?? 1,
    });
    const cfg = amenity.config;
    this.editConfigForm.reset({
      slotDuration: cfg?.slotDuration ?? 30,
      operationalStart: cfg?.operationalStart ?? '07:00',
      operationalEnd: cfg?.operationalEnd ?? '21:00',
      openWindowDays: cfg?.openWindowDays ?? 1,
      openWindowTime: cfg?.openWindowTime ?? '19:00',
      penaltyHours: cfg?.penaltyHours ?? 1,
      penaltyDays: cfg?.penaltyDays ?? 2,
      weekendPenaltyDays: cfg?.weekendPenaltyDays ?? 14,
    });
  }

  openCreateModal(): void {
    this.createForm.reset({
      name: '',
      location: '',
      description: '',
      capacity: 1,
      slotDuration: 30,
      operationalStart: '07:00',
      operationalEnd: '21:00',
      openWindowDays: 1,
      openWindowTime: '19:00',
      penaltyHours: 1,
      penaltyDays: 2,
      weekendPenaltyDays: 14,
    });
    this.showCreateModal.set(true);
  }

  closeModals(): void {
    if (this.busy()) return;
    this.showCreateModal.set(false);
    this.deleteTarget.set(null);
    this.deleteConflictCount.set(null);
  }

  submitCreate(): void {
    if (this.createForm.invalid || this.busy()) {
      this.createForm.markAllAsTouched();
      return;
    }
    const v = this.createForm.getRawValue();
    this.busy.set(true);
    this.clearFeedback();

    this.adminService
      .createAmenity({
        name: v.name,
        location: v.location || undefined,
        description: v.description || undefined,
        capacity: Number(v.capacity),
        config: {
          slotDuration: Number(v.slotDuration),
          operationalStart: v.operationalStart,
          operationalEnd: v.operationalEnd,
          openWindowDays: Number(v.openWindowDays),
          openWindowTime: v.openWindowTime,
          penaltyHours: Number(v.penaltyHours),
          penaltyDays: Number(v.penaltyDays),
          weekendPenaltyDays: Number(v.weekendPenaltyDays),
        },
      })
      .subscribe({
        next: (created) => {
          this.busy.set(false);
          this.showCreateModal.set(false);
          this.successMessage.set(`Created "${created.name}".`);
          this.loadAmenities(created.id);
        },
        error: (err) => {
          this.busy.set(false);
          this.setError(err, 'Failed to create amenity.');
        },
      });
  }

  saveDetails(amenityId: string): void {
    if (this.editDetailsForm.invalid || this.busy()) return;
    const v = this.editDetailsForm.getRawValue();
    this.busy.set(true);
    this.clearFeedback();

    this.adminService
      .updateAmenity(amenityId, {
        name: v.name,
        location: v.location || null,
        description: v.description || null,
        capacity: Number(v.capacity),
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.successMessage.set('Amenity details updated.');
          this.loadAmenities(amenityId);
        },
        error: (err) => {
          this.busy.set(false);
          this.setError(err, 'Failed to update details.');
        },
      });
  }

  saveConfig(amenityId: string): void {
    if (this.editConfigForm.invalid || this.busy()) return;
    const v = this.editConfigForm.getRawValue();
    this.busy.set(true);
    this.clearFeedback();

    this.adminService
      .updateConfig(amenityId, {
        slotDuration: Number(v.slotDuration),
        operationalStart: v.operationalStart,
        operationalEnd: v.operationalEnd,
        openWindowDays: Number(v.openWindowDays),
        openWindowTime: v.openWindowTime,
        penaltyHours: Number(v.penaltyHours),
        penaltyDays: Number(v.penaltyDays),
        weekendPenaltyDays: Number(v.weekendPenaltyDays),
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.successMessage.set('Booking rules and penalties saved.');
          this.loadAmenities(amenityId);
        },
        error: (err) => {
          this.busy.set(false);
          this.setError(err, 'Failed to save configuration.');
        },
      });
  }

  addQuota(amenityId: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.clearFeedback();

    this.adminService
      .addQuota(amenityId, {
        limit: Number(this.newQuotaLimit()),
        period: this.newQuotaPeriod(),
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.successMessage.set('Quota rule added.');
          this.loadAmenities(amenityId);
        },
        error: (err) => {
          this.busy.set(false);
          this.setError(err, 'Failed to add quota.');
        },
      });
  }

  removeQuota(amenityId: string, quotaId: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.clearFeedback();

    this.adminService.removeQuota(amenityId, quotaId).subscribe({
      next: () => {
        this.busy.set(false);
        this.successMessage.set('Quota rule removed.');
        this.loadAmenities(amenityId);
      },
      error: (err) => {
        this.busy.set(false);
        this.setError(err, 'Failed to remove quota.');
      },
    });
  }

  addBlockage(amenityId: string): void {
    if (this.busy()) return;
    const kind = this.newBlockageType();
    const payload: {
      dayOfWeek?: number | null;
      specificDate?: string | null;
      startTime: string;
      endTime: string;
      reason?: string;
    } = {
      startTime: this.newBlockageStart(),
      endTime: this.newBlockageEnd(),
      reason: this.newBlockageReason().trim() || undefined,
    };

    if (kind === 'WEEKLY') {
      payload.dayOfWeek = Number(this.newBlockageDay());
    } else if (kind === 'SPECIFIC') {
      if (!this.newBlockageDate()) {
        this.errorMessage.set('Please select a date for a one-off blockage.');
        return;
      }
      payload.specificDate = new Date(`${this.newBlockageDate()}T00:00:00`).toISOString();
    }

    this.busy.set(true);
    this.clearFeedback();

    this.adminService.addBlockage(amenityId, payload).subscribe({
      next: () => {
        this.busy.set(false);
        this.newBlockageReason.set('');
        this.successMessage.set('Maintenance blockage added.');
        this.loadAmenities(amenityId);
      },
      error: (err) => {
        this.busy.set(false);
        this.setError(err, 'Failed to add maintenance blockage.');
      },
    });
  }

  removeBlockage(amenityId: string, blockageId: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.clearFeedback();

    this.adminService.removeBlockage(amenityId, blockageId).subscribe({
      next: () => {
        this.busy.set(false);
        this.successMessage.set('Maintenance blockage removed.');
        this.loadAmenities(amenityId);
      },
      error: (err) => {
        this.busy.set(false);
        this.setError(err, 'Failed to remove blockage.');
      },
    });
  }

  requestDelete(amenity: AdminAmenity): void {
    this.deleteTarget.set(amenity);
    this.deleteConflictCount.set(
      amenity.upcomingBookingsCount > 0 ? amenity.upcomingBookingsCount : null,
    );
  }

  confirmDelete(force: boolean): void {
    const target = this.deleteTarget();
    if (!target || this.busy()) return;

    this.busy.set(true);
    this.clearFeedback();

    this.adminService.deleteAmenity(target.id, force).subscribe({
      next: () => {
        this.busy.set(false);
        this.deleteTarget.set(null);
        this.deleteConflictCount.set(null);
        this.expandedId.set(null);
        this.successMessage.set(`Removed "${target.name}".`);
        this.loadAmenities(null);
      },
      error: (err) => {
        this.busy.set(false);
        if (err?.status === 409 && err?.error?.upcomingBookingsCount) {
          this.deleteConflictCount.set(err.error.upcomingBookingsCount);
          return;
        }
        this.deleteTarget.set(null);
        this.setError(err, 'Failed to remove amenity.');
      },
    });
  }

  formatBlockageSchedule(b: AmenityBlockage): string {
    if (b.dayOfWeek !== null && b.dayOfWeek !== undefined) {
      return `Every ${DAY_NAMES[b.dayOfWeek] ?? 'Day'}`;
    }
    if (b.specificDate) {
      return 'One-off date';
    }
    return 'Daily';
  }

  private clearFeedback(): void {
    this.errorMessage.set('');
    this.successMessage.set('');
  }

  private setError(err: any, fallback: string): void {
    const msg = err?.error?.message;
    this.errorMessage.set(Array.isArray(msg) ? msg.join('. ') : msg || fallback);
  }
}
