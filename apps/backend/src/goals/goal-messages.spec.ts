import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateGoalDto,
  ExploreGoalQueryDto,
  UpdateGoalDto,
} from './dto/goal.dto';
import { GOAL_NOT_FOUND, TARGET_DATE_AHEAD } from './goals.service';

/**
 * Tone lint for everything the Goals API itself says (Story 7.6). Validation
 * messages describe the format a field needs ("must be a whole number" is
 * format grammar, not an instruction about money); they never judge, tell the
 * person what to do with money, or alarm.
 */
const BANNED = [
  /\b(you should|you must|need to|have to)\b/i,
  /\b(cut|reduce|avoid|stop|skip)\b/i,
  /\b(waste|wasteful|discretionary|unnecessary|avoidable|overspen[dt])\w*/i,
  /\b(behind|on track|off track|fail|failed|failing|missed|overdue|late)\b/i,
  /\b(congrat\w*|great|well done|awesome|amazing|celebrat\w*)\b/i,
  /\b(warning|alert|danger|risk|urgent|unfortunately|bad|poor)\b/i,
  /!/,
];

async function messages(cls: new () => object, body: object) {
  const errors = await validate(plainToInstance(cls, body), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.flatMap((e) => Object.values(e.constraints ?? {}));
}

describe('goal API messages', () => {
  it('are plain and free of judgement, instruction or alarm', async () => {
    const all = [
      GOAL_NOT_FOUND,
      TARGET_DATE_AHEAD,
      ...(await messages(CreateGoalDto, {
        name: '   ',
        targetAmountMinor: 0,
        savedAmountMinor: -1,
        targetDate: '2026-02-30',
        note: 'x'.repeat(201),
        extra: 1,
      })),
      ...(await messages(CreateGoalDto, {
        name: 'x'.repeat(61),
        targetAmountMinor: 1.5,
        savedAmountMinor: 10 ** 15,
      })),
      ...(await messages(UpdateGoalDto, {
        name: '',
        targetAmountMinor: 'a',
        savedAmountMinor: 0.5,
        targetDate: 'tomorrow',
        status: 'DONE',
      })),
      ...(await messages(ExploreGoalQueryDto, { changeMinor: 'x' })),
    ];
    expect(all.length).toBeGreaterThan(8);
    // The framework's own unknown-field message is not Goals copy.
    const offenders = all
      .filter((m) => !m.startsWith('property '))
      .filter((m) => BANNED.some((re) => re.test(m)));
    expect(offenders).toEqual([]);
  });

  it('rejects unknown fields rather than binding them', async () => {
    const errors = await validate(
      plainToInstance(CreateGoalDto, {
        name: 'a',
        targetAmountMinor: 100,
        userId: 'someone-else',
        status: 'COMPLETED',
      }),
      { whitelist: true, forbidNonWhitelisted: true },
    );
    expect(errors.map((e) => e.property).sort()).toEqual(['status', 'userId']);
  });

  it('trims the name and treats a blank note as no note', async () => {
    const dto = plainToInstance(CreateGoalDto, {
      name: '  Holiday  ',
      targetAmountMinor: 100,
      note: '   ',
    });
    expect(dto.name).toBe('Holiday');
    expect(dto.note).toBeNull();
    expect(await validate(dto)).toEqual([]);
  });
});
