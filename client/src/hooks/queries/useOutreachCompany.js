import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { getOutreachCompany } from '../../services/outreachService';

const useOutreachCompany = (companyId) => {
  const admin = useSelector((state) => state.auth.admin);

  return useQuery({
    queryKey: ['outreachCompany', companyId],
    queryFn: () => getOutreachCompany(companyId),
    enabled: !!admin && !!companyId,
  });
};

export default useOutreachCompany;
