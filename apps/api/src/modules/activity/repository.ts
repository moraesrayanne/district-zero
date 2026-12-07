import { type ActivityDetails } from '@dz/shared';
import { type Db } from '../../platform/db';
import { activity } from './schema';

export interface NewActivity {
  at: Date;
  actorUserId: number | null;
  action: string;
  details: ActivityDetails;
  ip: string | null;
}

export interface ActivityRepository {
  insert(record: NewActivity): Promise<number>;
}

export function createActivityRepository(db: Db): ActivityRepository {
  return {
    async insert(record) {
      const [row] = await db.insert(activity).values(record).returning({ id: activity.id });
      if (!row) throw new Error('the activity insert returned no row');
      return row.id;
    },
  };
}
