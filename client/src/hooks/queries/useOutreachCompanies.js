import { useQuery } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import { getOutreachCompanies } from '../../services/outreachService';

const useOutreachCompanies = (params = {}) => {
  const admin = useSelector((state) => state.auth.admin);

  return useQuery({
    queryKey: ['outreachCompanies', params],
    queryFn: () => getOutreachCompanies(params),
    enabled: !!admin,
  });
};

export default useOutreachCompanies;
