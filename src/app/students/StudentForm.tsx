'use client';

import { useMemo, useState } from 'react';

import { useRouter } from 'next/navigation';

import { Gender, Relationship } from '@prisma/client';

import ActionModal, { type ActionModalButton } from '@/components/common/ActionModal';
import FormField, { INPUT_CLASS_NAME } from '@/components/common/FormField';
import RestrictedInput from '@/components/common/RestrictedInput';
import { useToast } from '@/components/common/ToastProvider';
import type { StudentInputPayload } from '@/lib/validation/student';

type StudentFormMode = 'create' | 'edit';

type StudentFormProps = {
  mode: StudentFormMode;
  studentId?: string;
  initialValues: StudentInputPayload;
};

type FieldErrorMap = Partial<Record<keyof StudentInputPayload, string>>;

type MutationErrorResponse = {
  message: string;
  errors?: Record<string, string>;
};

/**
 * 학생 등록/수정 폼을 렌더링하고 API를 통해 저장한다.
 */
export default function StudentForm({ mode, studentId, initialValues }: StudentFormProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  /**
   * 폼 입력값을 API 요청 본문 형태로 변환한다.
   */
  function buildPayload(form: HTMLFormElement): StudentInputPayload {
    const formData = new FormData(form);
    const readValue = (key: keyof StudentInputPayload): string => {
      const value = formData.get(key);
      return typeof value === 'string' ? value : '';
    };

    return {
      name: readValue('name'),
      gender: readValue('gender'),
      birth_date: readValue('birth_date'),
      address: readValue('address'),
      phone: readValue('phone'),
      guardian_name: readValue('guardian_name'),
      guardian_relationship: readValue('guardian_relationship'),
      guardian_phone: readValue('guardian_phone'),
    };
  }

  /**
   * 학생 정보를 저장한다.
   */
  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const form = event.currentTarget;
    setIsSubmitting(true);
    setFieldErrors({});

    try {
      const response = await fetch(mode === 'create' ? '/api/students' : `/api/students/${studentId}`, {
        method: mode === 'create' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(buildPayload(form)),
      });

      if (!response.ok) {
        const errorPayload = (await response.json().catch(() => null)) as MutationErrorResponse | null;

        if (errorPayload?.message === 'invalid_input' && errorPayload.errors) {
          setFieldErrors(errorPayload.errors as FieldErrorMap);
          showToast({
            variant: 'error',
            message: '입력값을 확인해 주세요.',
            description: Object.values(errorPayload.errors)[0],
          });
          return;
        }

        showToast({
          variant: 'error',
          message: mode === 'create' ? '학생 등록에 실패했습니다.' : '학생 수정에 실패했습니다.',
          description:
            response.status === 403
              ? '권한이 없습니다.'
              : response.status === 404
                ? '이미 삭제되었거나 존재하지 않습니다.'
                : '잠시 후 다시 시도해 주세요.',
        });
        return;
      }

      if (mode === 'create') {
        form.reset();
        showToast({ variant: 'success', message: '학생을 등록했습니다.' });
        return;
      }

      showToast({ variant: 'success', message: '학생 정보를 수정했습니다.' });
      router.refresh();
    } catch {
      showToast({
        variant: 'error',
        message: '요청을 처리하지 못했습니다.',
        description: '네트워크 상태를 확인한 뒤 다시 시도해 주세요.',
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  /**
   * 학생을 삭제하고 목록으로 이동한다.
   */
  async function handleDeleteStudent() {
    if (isDeleting) {
      return;
    }

    setIsDeleting(true);

    try {
      const response = await fetch(`/api/students/${studentId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });

      // 이미 삭제된 학생(404)이면 삭제가 끝난 것과 같으므로 목록으로 보낸다.
      if (!response.ok && response.status !== 404) {
        throw new Error('delete_failed');
      }

      setIsDeleteModalOpen(false);
      router.push('/students?success_code=student_deleted');
    } catch {
      showToast({
        variant: 'error',
        message: '학생 삭제에 실패했습니다.',
        description: '잠시 후 다시 시도해 주세요.',
      });
    } finally {
      setIsDeleting(false);
    }
  }

  const deleteModalButtons = useMemo<ActionModalButton[]>(
    () => [
      { label: '취소', tone: 'neutral', variant: 'outline', autoClose: true, disabled: isDeleting },
      {
        label: isDeleting ? '삭제 중...' : '삭제',
        tone: 'danger',
        variant: 'solid',
        disabled: isDeleting,
        onClick: handleDeleteStudent,
      },
    ],
    [isDeleting]
  );

  return (
    <>
      <form onSubmit={handleSubmit} className="mt-6 grid gap-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label="이름" required error={fieldErrors.name}>
            <input name="name" type="text" defaultValue={initialValues.name} className={INPUT_CLASS_NAME} />
          </FormField>

          <FormField label="성별" required error={fieldErrors.gender}>
            <select name="gender" defaultValue={initialValues.gender} className={INPUT_CLASS_NAME}>
              <option value="">선택</option>
              <option value={Gender.MALE}>남</option>
              <option value={Gender.FEMALE}>여</option>
            </select>
          </FormField>

          <FormField label="생년월일" required error={fieldErrors.birth_date}>
            <input name="birth_date" type="date" defaultValue={initialValues.birth_date} className={INPUT_CLASS_NAME} />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            label="주소 (시, 구, 동까지만 입력)"
            required
            error={fieldErrors.address}
            className="sm:col-span-2"
          >
            <input name="address" type="text" defaultValue={initialValues.address} className={INPUT_CLASS_NAME} />
          </FormField>

          <FormField label="전화번호" showOptional error={fieldErrors.phone}>
            <RestrictedInput
              filterType="phone"
              name="phone"
              type="text"
              inputMode="numeric"
              placeholder="010-0000-0000"
              maxLength={13}
              defaultValue={initialValues.phone}
              className={INPUT_CLASS_NAME}
            />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label="보호자 성함" error={fieldErrors.guardian_name}>
            <input
              name="guardian_name"
              type="text"
              defaultValue={initialValues.guardian_name}
              className={INPUT_CLASS_NAME}
            />
          </FormField>

          <FormField label="관계" error={fieldErrors.guardian_relationship}>
            <select
              name="guardian_relationship"
              defaultValue={initialValues.guardian_relationship}
              className={INPUT_CLASS_NAME}
            >
              <option value="">선택</option>
              <option value={Relationship.FATHER}>부</option>
              <option value={Relationship.MOTHER}>모</option>
              <option value={Relationship.GRANDFATHER}>조부</option>
              <option value={Relationship.GRANDMOTHER}>조모</option>
              <option value={Relationship.ETC}>기타</option>
            </select>
          </FormField>

          <FormField label="보호자 전화번호" error={fieldErrors.guardian_phone}>
            <RestrictedInput
              filterType="phone"
              name="guardian_phone"
              type="text"
              inputMode="numeric"
              placeholder="010-0000-0000"
              maxLength={13}
              defaultValue={initialValues.guardian_phone}
              className={INPUT_CLASS_NAME}
            />
          </FormField>
        </div>

        <div className="mt-2 flex justify-end gap-2">
          <button type="submit" disabled={isSubmitting} className="btn btn-primary btn-md">
            {isSubmitting ? '저장 중...' : mode === 'create' ? '등록' : '수정'}
          </button>
          {mode === 'edit' ? (
            <button
              type="button"
              onClick={() => setIsDeleteModalOpen(true)}
              disabled={isDeleting}
              className="btn btn-danger btn-md"
            >
              삭제
            </button>
          ) : null}
        </div>
      </form>

      {mode === 'edit' ? (
        <ActionModal
          isOpen={isDeleteModalOpen}
          title="학생 삭제"
          message="정말 삭제하시겠습니까?"
          buttons={deleteModalButtons}
          onClose={() => setIsDeleteModalOpen(false)}
        />
      ) : null}
    </>
  );
}
