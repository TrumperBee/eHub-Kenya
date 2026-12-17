import axios from 'axios';
import { BACKEND_URL } from '../utils/constants';

/** Live platform fee percentage from settings/platformFee.feePercent. */
export const getPlatformFeePercent = async () => {
  const { data } = await axios.get(`${BACKEND_URL}/api/settings/platform-fee`);
  const feePercent = Number(data?.feePercent);
  return Number.isFinite(feePercent) && feePercent > 0 ? feePercent : 0;
};
