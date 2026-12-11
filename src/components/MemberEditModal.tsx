import React, { useState } from 'react';
import { Save } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { Member, MemberGroup, MemberRole, MemberUpdatePayload } from '../types';
import { Button, Input, Modal, Select } from './ui';

interface MemberEditModalProps {
  t: TranslationDict;
  member: Member;
  groups: MemberGroup[];
  isAdmin: boolean;
  onClose: () => void;
  onSave: (memberId: string, payload: MemberUpdatePayload) => Promise<void>;
}

export const MemberEditModal: React.FC<MemberEditModalProps> = ({
  t,
  member,
  groups,
  isAdmin,
  onClose,
  onSave,
}) => {
  const [fullName, setFullName] = useState(member.fullName);
  const [email, setEmail] = useState(member.email);
  const [phone, setPhone] = useState(member.phone);
  const [organization, setOrganization] = useState(member.organization);
  const [title, setTitle] = useState(member.title);
  const [branchCode, setBranchCode] = useState(member.branchCode);
  const [role, setRole] = useState<MemberRole>(member.role);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleClose = () => {
    if (!saving) onClose();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload: MemberUpdatePayload = {
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        organization: organization.trim(),
        title: title.trim(),
        ...(isAdmin ? { branchCode, role } : {}),
      };
      await onSave(member.id, payload);
      onClose();
    } catch {
      setError(t.members.updateFailed);
    } finally {
      setSaving(false);
    }
  };

  const groupOptions = groups.map((group) => ({
    value: group.code,
    label: `${group.code} — ${group.name}`,
  }));
  if (!groupOptions.some((option) => option.value === member.branchCode)) {
    groupOptions.unshift({ value: member.branchCode, label: `${member.branchCode} — ${member.branchName}` });
  }

  return (
    <Modal
      isOpen
      size="lg"
      title={t.members.editMember}
      titleId="member-edit-modal-title"
      closeLabel={t.common.close}
      onClose={handleClose}
      onBackdropClick={false}
      closeDisabled={saving}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={handleClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="member-edit-form" variant="primary" loading={saving}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {t.common.save}
          </Button>
        </div>
      }
    >
      <form id="member-edit-form" onSubmit={handleSubmit} className="space-y-4">
        {!isAdmin && (
          <p className="rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] px-3 py-2 text-sm text-[var(--kcn-text-muted)]">
            {t.members.groupAdminEditNotice}
          </p>
        )}
        {isAdmin && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              id="member-edit-group"
              label={t.members.branchCode}
              options={groupOptions}
              value={branchCode}
              onChange={(event) => setBranchCode(event.target.value)}
            />
            <Select
              id="member-edit-role"
              label={t.members.role}
              value={role}
              onChange={(event) => setRole(event.target.value as MemberRole)}
              options={[
                { value: 'member', label: t.members.roleMember },
                { value: 'author', label: t.members.roleAuthor },
                { value: 'approver', label: t.members.roleApprover },
                { value: 'admin', label: t.members.roleAdmin },
              ]}
            />
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            id="member-edit-name"
            label={t.members.fullName}
            autoComplete="name"
            required
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
          <Input
            id="member-edit-title"
            label={t.members.titleField}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <Input
            id="member-edit-organization"
            label={t.members.organization}
            required
            value={organization}
            onChange={(event) => setOrganization(event.target.value)}
          />
          <Input
            id="member-edit-email"
            label={t.members.email}
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Input
            id="member-edit-phone"
            label={t.members.phone}
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
};
