import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ChatService } from './chat.service';

function makeService() {
  const roomRepo = { findOne: jest.fn(), update: jest.fn() };
  const msgRepo = { findOne: jest.fn() };
  const dataSource = { query: jest.fn() };
  const service = new ChatService(
    roomRepo as any,
    msgRepo as any,
    {} as any,
    {} as any,
    {} as any,
    dataSource as any,
    {} as any,
  );
  return { service, roomRepo, msgRepo, dataSource };
}

describe('ChatService admin moderation', () => {
  describe('resolveUser', () => {
    it('looks up numeric identifiers by id', async () => {
      const { service, dataSource } = makeService();
      dataSource.query.mockResolvedValue([{ id: 42, username: 'ama', role: 'user' }]);
      await expect(service.resolveUser('42')).resolves.toEqual({ id: 42, username: 'ama', role: 'user' });
      expect(dataSource.query.mock.calls[0][0]).toContain('WHERE id = $1');
      expect(dataSource.query.mock.calls[0][1]).toEqual([42]);
    });

    it('looks up usernames case-insensitively and strips a leading @', async () => {
      const { service, dataSource } = makeService();
      dataSource.query.mockResolvedValue([{ id: 7, username: 'Kojo', role: 'tipster' }]);
      await service.resolveUser('@kojo');
      expect(dataSource.query.mock.calls[0][0]).toContain('LOWER(username) = LOWER($1)');
      expect(dataSource.query.mock.calls[0][1]).toEqual(['kojo']);
    });

    it('rejects empty and unknown identifiers', async () => {
      const { service, dataSource } = makeService();
      await expect(service.resolveUser('  ')).rejects.toBeInstanceOf(BadRequestException);
      dataSource.query.mockResolvedValue([]);
      await expect(service.resolveUser('ghost')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('adminIssueBan', () => {
    it('refuses to restrict admins', async () => {
      const { service, dataSource } = makeService();
      dataSource.query.mockResolvedValue([{ id: 1, username: 'boss', role: 'admin' }]);
      await expect(service.adminIssueBan('boss', 'ban', null, '', 9)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('requires a duration for mutes', async () => {
      const { service, dataSource } = makeService();
      dataSource.query.mockResolvedValue([{ id: 3, username: 'u', role: 'user' }]);
      await expect(service.adminIssueBan('u', 'mute', null, '', 9)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('issues the ban against the resolved user id', async () => {
      const { service, dataSource } = makeService();
      dataSource.query.mockResolvedValue([{ id: 3, username: 'u', role: 'user' }]);
      const issue = jest.spyOn(service, 'issueBan').mockResolvedValue(undefined as any);
      await expect(service.adminIssueBan('u', 'ban', 60, 'spam', 9)).resolves.toEqual({ userId: 3, username: 'u' });
      expect(issue).toHaveBeenCalledWith(3, 'ban', 60, 'spam', 9);
    });
  });

  describe('updateRoom', () => {
    it('only applies whitelisted fields', async () => {
      const { service, roomRepo } = makeService();
      roomRepo.findOne.mockResolvedValue({ id: 2 });
      await service.updateRoom(1, 2, {
        name: '  Lounge ',
        sortOrder: 3,
        isActive: false,
        pinnedMessageId: 99,
        slug: 'hijack',
      } as any);
      expect(roomRepo.update).toHaveBeenCalledWith(2, { name: 'Lounge', sortOrder: 3, isActive: false });
    });

    it('rejects blank names', async () => {
      const { service, roomRepo } = makeService();
      roomRepo.findOne.mockResolvedValue({ id: 2 });
      await expect(service.updateRoom(1, 2, { name: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('pinMessageChecked', () => {
    it('rejects messages from another room', async () => {
      const { service, msgRepo } = makeService();
      jest.spyOn(service, 'getRoom').mockResolvedValue({ id: 1, slug: 'general' } as any);
      msgRepo.findOne.mockResolvedValue({ id: 5, roomId: 2, isDeleted: false });
      await expect(service.pinMessageChecked('general', 5)).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('dismissFlag', () => {
    it('clears the flag and marks reports reviewed', async () => {
      const { service, msgRepo, dataSource } = makeService();
      msgRepo.findOne.mockResolvedValue({ id: 5 });
      await service.dismissFlag(9, 5);
      const sql = dataSource.query.mock.calls.map((c) => c[0]).join('\n');
      expect(sql).toContain('is_flagged = FALSE');
      expect(sql).toContain('reviewed_by = $2');
    });
  });
});
