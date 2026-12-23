import { Controller, Get } from '@nestjs/common'
import { Db } from './db.js'
import { Public } from './guard.js'

/** For the machine that watches the app: 200 when the app and its database answer. It tells nothing else. */
@Controller('health')
export class HealthController {
  constructor(private db: Db) {}
  @Get() @Public()
  async health() {
    await this.db.ready()
    return { ok: true }
  }
}
