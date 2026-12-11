import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { getOutreachConversation } from '../../services/outreachService';

const useOutreachConversation = (companyId) => {
  const admin = useSelector((state) => state.auth.admin);

  return useQuery({
    queryKey: ['outreachConversation', companyId],
    queryFn: () => getOutreachConversation(companyId),
    enabled: !!admin && !!companyId,
    retry: false,
    staleTime: 60000,
  });
};

export default useOutreachConversation;
