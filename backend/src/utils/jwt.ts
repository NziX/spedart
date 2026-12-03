import jwt = require('jsonwebtoken');

export const generateTrackToken = ({
  payload,
  expiresIn,
}: {
  payload: any;
  expiresIn?: string;
}) => {
  const signOptions = expiresIn ? { expiresIn } : {};
  return jwt.sign({ payload }, process.env.SECRET as string, signOptions);
};

export const generateToken = (payload: any, expiresIn: string = '7d') => {
  return jwt.sign(payload, process.env.SECRET as string, { expiresIn });
};

export const verifyToken = (token: string) => {
  return jwt.verify(token, process.env.SECRET as string);
};

// extract payload from token

export const extractPayload = (token: string) => {
  const payload = verifyToken(token);
  return payload;
};
