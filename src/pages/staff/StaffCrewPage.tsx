import { StaffLayout } from '../../layouts/StaffLayout';
import { STAFF_PORTALS } from '../../config/appConfig';
import { StaffRole } from '../../types/staff';

export function StaffCrewPage() {
  return <StaffLayout portal={STAFF_PORTALS[StaffRole.Crew]} />;
}
