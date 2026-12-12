import {
  IsIn,
  IsOptional,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { isCalendarDate } from '../../common/calendar';

@ValidatorConstraint({ name: 'anchorDate', async: false })
class AnchorDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return isCalendarDate(value);
  }

  defaultMessage() {
    return 'anchor must be a real calendar date written as YYYY-MM-DD';
  }
}

export class DashboardQueryDto {
  @IsIn(['week', 'month', 'year'])
  period!: 'week' | 'month' | 'year';

  /** Any date inside the wanted period; omitted means the current one. */
  @IsOptional()
  @Validate(AnchorDateConstraint)
  anchor?: string;
}
