import type { Metadata } from 'next';

import { getServerSession } from 'next-auth';

import StatusCard from '@/components/common/StatusCard';
import { authOptions } from '@/lib/auth';

export const metadata: Metadata = {
  title: '승인 대기',
};

/**
 * 승인 대기 안내 페이지를 렌더링한다.
 * 삭제된 교사는 세션에 교사 id가 없다. 다시 로그인해야 가입 요청이 새로 생기므로 기다리라는 안내 대신 재로그인을 안내한다.
 */
export default async function PendingPage() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return (
      <StatusCard
        title="계정 정보가 없습니다"
        description={`관리자가 계정을 삭제했습니다. \n로그아웃 후 다시 로그인하면 \n승인 요청이 새로 등록됩니다.`}
      />
    );
  }

  return (
    <StatusCard
      title="승인 대기 중입니다"
      description={`관리자 승인 후 서비스를 이용할 수 있습니다. \n승인이 완료될 때까지 잠시만 기다려 주세요.`}
    />
  );
}
